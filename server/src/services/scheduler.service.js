import { randomBytes } from "node:crypto";

import Execution from "../models/execution.model.js";
import Schedule from "../models/schedule.model.js";
import ScheduledOccurrence from "../models/scheduled-occurrence.model.js";
import Company from "../models/company.model.js";
import Workflow from "../models/workflow.model.js";
import WorkflowExecutionLock from "../models/workflow-execution-lock.model.js";
import {
  SCHEDULER_BATCH_SIZE,
  SCHEDULER_LEASE_MS,
  SCHEDULER_POLL_INTERVAL_MS,
  SCHEDULER_RENEW_INTERVAL_MS,
} from "../config/scheduler.config.js";
import {
  executeWorkflow,
  getWorkflowSnapshot,
} from "./execution.service.js";
import { validateWorkflowGraph } from "./graph-validation.service.js";
import { calculateNextRun } from "./schedule-recurrence.service.js";

let schedulerTimer = null;
let schedulerRunning = false;
let schedulerAcceptingClaims = true;
const schedulerCycles = new Set();
const activeExecutions = new Map();
const invalidScheduleTriggerReason = "Workflow trigger changed or is invalid";

function uniqueKey(scheduleId, intendedAt) {
  return `${scheduleId}:${intendedAt.toISOString()}`;
}

function isScheduleWorkflowValid(workflow) {
  try {
    return validateWorkflowGraph(workflow).triggerType === "schedule";
  } catch (error) {
    if (error?.statusCode !== 400) {
      throw error;
    }
    return false;
  }
}

async function reconcileSchedulePointer(schedule, occurrence, pauseReason) {
  if (
    !schedule?.claimToken ||
    schedule.claimToken !== occurrence?.claimToken ||
    !schedule.runningOccurrenceId ||
    schedule.runningOccurrenceId.toString() !== occurrence._id.toString()
  ) {
    return null;
  }

  const set = {
    runningOccurrenceId: null,
    claimedBy: null,
    claimToken: null,
    claimedAt: null,
    leaseExpiresAt: null,
  };
  const update = { $set: set };
  if (pauseReason && schedule.status === "active") {
    set.status = "paused";
    set.active = false;
    set.pauseReason = pauseReason;
    update.$inc = { version: 1 };
  }

  return Schedule.updateOne(
    {
      _id: schedule._id,
      version: schedule.version,
      claimToken: occurrence.claimToken,
      claimedBy: schedule.claimedBy,
      coordinationEpoch: schedule.coordinationEpoch,
      coordinationState: "idle",
      runningOccurrenceId: occurrence._id,
    },
    update,
  );
}

async function getInvalidScheduleTriggerReason(schedule) {
  const workflow = await Workflow.findOne({
    _id: schedule.workflowId,
    ownerId: schedule.ownerId,
  });
  return workflow && isScheduleWorkflowValid(workflow)
    ? null
    : invalidScheduleTriggerReason;
}

async function reconcileOccurrenceSchedulePointer(occurrence) {
  const schedule = await Schedule.findOne({
    _id: occurrence.scheduleId,
    claimToken: occurrence.claimToken,
    runningOccurrenceId: occurrence._id,
  }).lean();
  if (!schedule) {
    return;
  }
  const pauseReason = await getInvalidScheduleTriggerReason(schedule);
  await reconcileSchedulePointer(schedule, occurrence, pauseReason);
}

async function recoverInvalidSchedulePointer(schedule, occurrence, pauseReason, now) {
  const recoveryToken = randomBytes(32).toString("hex");
  const recoveryLock = await acquireWorkflowLock(
    schedule.workflowId,
    schedule.ownerId,
    recoveryToken,
    now,
  );
  if (!recoveryLock) {
    return;
  }

  let retainRecoveryLock = false;
  try {
    const currentOccurrence = await ScheduledOccurrence.findOne({
      _id: occurrence._id,
      scheduleId: schedule._id,
      claimToken: occurrence.claimToken,
      scheduleVersion: occurrence.scheduleVersion,
      status: { $in: ["pending", "claimed", "running"] },
    }).lean();
    if (!currentOccurrence) {
      return;
    }

    const execution = currentOccurrence.executionId
      ? await Execution.findById(currentOccurrence.executionId).lean()
      : await Execution.findOne({
          occurrenceId: currentOccurrence._id,
        }).lean();
    if (execution?.status === "Success" || execution?.status === "Failed") {
      const runningOccurrence = await ScheduledOccurrence.updateOne(
        {
          _id: currentOccurrence._id,
          claimToken: currentOccurrence.claimToken,
          scheduleVersion: currentOccurrence.scheduleVersion,
          status: { $in: ["pending", "claimed", "running"] },
        },
        {
          $set: {
            status: execution.status === "Success" ? "completed" : "failed",
            leaseExpiresAt: null,
          },
        },
      );
    } else {
      retainRecoveryLock = Boolean(
        execution && execution.actionsStarted !== false,
      );
      await markUncertainFromLeaseLoss(
        execution || { _id: null },
        currentOccurrence,
        currentOccurrence.claimToken,
        execution?.lockGeneration ?? recoveryLock.generation,
        recoveryToken,
        recoveryLock.generation,
      );
    }
    await reconcileSchedulePointer(schedule, currentOccurrence, pauseReason);
  } finally {
    if (!retainRecoveryLock) {
      await releaseWorkflowLock(recoveryLock, recoveryToken);
    }
  }
}

export async function acquireWorkflowLock(workflowId, ownerId, ownerToken, now) {
  const expiresAt = new Date(now.getTime() + SCHEDULER_LEASE_MS);
  const existing = await WorkflowExecutionLock.findOneAndUpdate(
    {
      workflowId,
      $or: [
        { ownerToken: null },
        { ownerToken: { $exists: false } },
        { expiresAt: { $lte: now } },
      ],
    },
    {
      $set: { ownerId, ownerToken, expiresAt, claimedAt: now },
      $inc: { generation: 1 },
    },
    { returnDocument: "after" },
  );
  if (existing) {
    return existing;
  }

  try {
    return await WorkflowExecutionLock.create({
      workflowId,
      ownerId,
      ownerToken,
      generation: 1,
      expiresAt,
      claimedAt: now,
    });
  } catch (error) {
    if (error?.code !== 11000) {
      throw error;
    }
    return null;
  }
}

export async function renewWorkflowLock(lock, ownerToken, now) {
  if (!lock?.generation) {
    return null;
  }
  return WorkflowExecutionLock.findOneAndUpdate(
    {
      workflowId: lock.workflowId,
      ownerToken,
      generation: lock.generation,
      expiresAt: { $gt: now },
    },
    { $set: { expiresAt: new Date(now.getTime() + SCHEDULER_LEASE_MS) } },
    { returnDocument: "after" },
  );
}

export async function releaseWorkflowLock(lock, ownerToken) {
  if (!lock?.generation) {
    return null;
  }
  return WorkflowExecutionLock.findOneAndUpdate(
    {
      workflowId: lock.workflowId,
      ownerToken,
      generation: lock.generation,
    },
    {
      $set: {
        ownerId: null,
        ownerToken: null,
        expiresAt: null,
        claimedAt: null,
      },
    },
    { returnDocument: "after" },
  );
}

export async function takeoverExpiredWorkflowLock(
  lock,
  recoveryToken,
  now = new Date(),
) {
  if (!lock?.ownerToken || !lock?.generation) {
    return null;
  }
  return WorkflowExecutionLock.findOneAndUpdate(
    {
      workflowId: lock.workflowId,
      ownerToken: lock.ownerToken,
      generation: lock.generation,
      expiresAt: { $lte: now },
    },
    {
      $set: {
        ownerToken: recoveryToken,
        expiresAt: new Date(now.getTime() + SCHEDULER_LEASE_MS),
        claimedAt: now,
      },
      $inc: { generation: 1 },
    },
    { returnDocument: "after" },
  );
}

// Shutdown fences active leases after its grace period; recovery only takes over expired leases.
async function fenceActiveWorkflowLockForShutdown(
  lock,
  recoveryToken,
  now,
) {
  if (!lock?.ownerToken || !lock?.generation) {
    return null;
  }
  return WorkflowExecutionLock.findOneAndUpdate(
    {
      workflowId: lock.workflowId,
      ownerToken: lock.ownerToken,
      generation: lock.generation,
    },
    {
      $set: {
        ownerToken: recoveryToken,
        expiresAt: new Date(now.getTime() + SCHEDULER_LEASE_MS),
        claimedAt: now,
      },
      $inc: { generation: 1 },
    },
    { returnDocument: "after" },
  );
}

async function pauseInvalidSchedule(schedule, claimToken, error) {
  await Schedule.updateOne(
    {
      _id: schedule._id,
      version: schedule.version,
      claimToken,
      claimedBy: schedule.claimedBy,
      coordinationEpoch: schedule.coordinationEpoch,
      coordinationState: "idle",
    },
    {
      $set: {
        status: "paused",
        active: false,
        pauseReason:
          error instanceof Error
            ? `Recurrence advancement failed: ${error.message}`
            : "Recurrence advancement failed",
        runningOccurrenceId: null,
        claimedBy: null,
        claimToken: null,
        claimedAt: null,
        leaseExpiresAt: null,
      },
      $inc: { version: 1 },
    },
  );
}

async function advanceSchedule(schedule, claimToken, fromDate) {
  if (schedule.type === "oneTime") {
    await Schedule.updateOne(
      {
        _id: schedule._id,
        version: schedule.version,
        claimToken,
        claimedBy: schedule.claimedBy,
        coordinationEpoch: schedule.coordinationEpoch,
        coordinationState: "idle",
        status: "active",
      },
      {
        $set: {
          status: "completed",
          active: false,
          runningOccurrenceId: null,
          claimedBy: null,
          claimToken: null,
          claimedAt: null,
          leaseExpiresAt: null,
          lastRunAt: fromDate,
        },
      },
    );
    return;
  }

  const nextSchedule = await Schedule.findById(schedule._id).lean();
  if (!nextSchedule) {
    return;
  }
  let nextRunAt;
  try {
    nextRunAt = calculateNextRun(nextSchedule, new Date());
  } catch (error) {
    await pauseInvalidSchedule(schedule, claimToken, error);
    return;
  }

  await Schedule.updateOne(
    {
      _id: schedule._id,
      version: schedule.version,
      claimToken,
      claimedBy: schedule.claimedBy,
      coordinationEpoch: schedule.coordinationEpoch,
      coordinationState: "idle",
      status: "active",
    },
    {
      $set: {
        nextRunAt,
        runningOccurrenceId: null,
        claimedBy: null,
        claimToken: null,
        claimedAt: null,
        leaseExpiresAt: null,
        lastRunAt: fromDate,
      },
    },
  );
}

async function cleanupFinishedSchedule(schedule, claimToken) {
  await Schedule.updateOne(
    {
      _id: schedule._id,
      version: schedule.version,
      claimToken,
      claimedBy: schedule.claimedBy,
      coordinationEpoch: schedule.coordinationEpoch,
      coordinationState: "idle",
    },
    {
      $set: {
        runningOccurrenceId: null,
        claimedBy: null,
        claimToken: null,
        claimedAt: null,
        leaseExpiresAt: null,
      },
    },
  );
}

async function createOrFindOccurrence(schedule, intendedAt, claimToken) {
  const key = uniqueKey(schedule._id, intendedAt);
  const coordinationEpoch = schedule.coordinationEpoch ?? 0;
  const claimedBy = schedule.claimedBy;
  try {
    const occurrence = await ScheduledOccurrence.create({
      scheduleId: schedule._id,
      ownerId: schedule.ownerId,
      companyId: schedule.companyId || null,
      workflowId: schedule.workflowId,
      intendedAt,
      uniqueKey: key,
      scheduleVersion: schedule.version,
      status: "claimed",
      claimToken,
      claimedBy,
      coordinationEpoch,
      coordinationState: "idle",
      leaseExpiresAt: new Date(Date.now() + SCHEDULER_LEASE_MS),
    });
    return { occurrence, created: true };
  } catch (error) {
    if (error?.code !== 11000) {
      throw error;
    }
    const occurrence = await ScheduledOccurrence.findOne({
      scheduleId: schedule._id,
      intendedAt,
      claimToken,
      claimedBy,
      coordinationEpoch,
      scheduleVersion: schedule.version,
    });
    return { occurrence, created: false };
  }
}

async function scheduleStillClaimed(schedule, claimToken, claimedBy, coordinationEpoch) {
  const current = await Schedule.findOne({
    _id: schedule._id,
    ownerId: schedule.ownerId,
    workflowId: schedule.workflowId,
    version: schedule.version,
    claimToken,
    claimedBy,
    coordinationEpoch,
    coordinationState: "idle",
  }).lean();
  return current;
}

async function cleanupLostCoordination({
  schedule,
  claimToken,
  claimedBy,
  coordinationEpoch,
  occurrence,
  execution,
  lock,
}) {
  const currentSchedule = await Schedule.findById(schedule._id).lean();
  if (
    currentSchedule?.coordinationState === "fencing" ||
    currentSchedule?.pendingFence?.fenceId
  ) {
    await reconcilePendingFences(schedule._id);
  }
  if (lock) {
    await releaseWorkflowLock(lock, claimToken);
  }
  let executionStatus = null;
  if (execution?._id) {
    const ambiguous =
      execution.actionsStarted === true ||
      execution.dispatchReservationId != null ||
      execution.coordinationState === "fencing";
    executionStatus = ambiguous ? "Uncertain" : "Failed";
    await Execution.updateOne(
      {
        _id: execution._id,
        occurrenceId: occurrence?._id,
        status: "Running",
        scheduleId: schedule._id,
        scheduleVersion: schedule.version,
        coordinationEpoch,
        lockOwnerToken: claimToken,
      },
      {
        $set: {
          status: executionStatus,
          coordinationState: "fencing",
          error: ambiguous
            ? {
                code: "SCHEDULE_EDIT_AFTER_DISPATCH_RESERVATION",
                message: "Schedule fencing occurred after execution dispatch was reserved",
              }
            : {
                code: "SCHEDULE_EDIT_FENCED_BEFORE_ACTION",
                message: "Schedule fencing occurred before execution dispatch",
              },
          completedAt: new Date(),
        },
      },
    );
  }
  if (occurrence?._id) {
    const runningOccurrence = await ScheduledOccurrence.updateOne(
      {
        _id: occurrence._id,
        scheduleId: schedule._id,
        claimToken,
        claimedBy,
        scheduleVersion: schedule.version,
        coordinationEpoch,
        status: { $in: ["pending", "claimed", "running"] },
      },
      {
        $set: {
          status:
            executionStatus === "Uncertain"
              ? "uncertain"
              : executionStatus === "Failed"
                ? "failed"
                : "failed",
          coordinationState: "fencing",
          leaseExpiresAt: null,
        },
      },
    );
  }
  await Schedule.updateOne(
    {
      _id: schedule._id,
      claimToken,
      claimedBy,
      coordinationEpoch,
      runningOccurrenceId: occurrence?._id || schedule.runningOccurrenceId,
    },
    {
      $set: {
        runningOccurrenceId: null,
        claimedBy: null,
        claimToken: null,
        claimedAt: null,
        leaseExpiresAt: null,
        dispatchReservation: null,
      },
    },
  );
}

async function pauseSuspendedCompanySchedule({
  schedule,
  claimToken,
  claimedBy,
  coordinationEpoch,
  occurrence,
  lock,
  execution = null,
}) {
  if (execution && execution.actionsStarted === false) {
    const now = new Date();
    const result = await Execution.updateOne(
      {
        _id: execution._id,
        status: "Running",
        actionsStarted: false,
        lockOwnerToken: claimToken,
      },
      {
        $set: {
          status: "Failed",
          error: {
            code: "COMPANY_SUSPENDED",
            message: "Company suspension prevented this scheduled execution",
          },
          completedAt: now,
          durationMs: Math.max(0, now.getTime() - execution.startedAt.getTime()),
        },
      },
    );
    if (result.modifiedCount === 1) {
      execution.status = "Failed";
    }
  }
  await ScheduledOccurrence.updateOne(
    {
      _id: occurrence._id,
      claimToken,
      status: { $in: ["claimed", "running"] },
    },
    { $set: { status: "skipped", leaseExpiresAt: null } },
  );
  const paused = await Schedule.updateOne(
    {
      _id: schedule._id,
      companyId: schedule.companyId,
      version: schedule.version,
      claimToken,
      claimedBy,
      coordinationEpoch,
      status: { $in: ["active", "paused"] },
    },
    {
      $set: {
        status: "paused",
        active: false,
        pauseReason: "Company suspended",
        runningOccurrenceId: null,
        claimedBy: null,
        claimToken: null,
        claimedAt: null,
        leaseExpiresAt: null,
        dispatchReservation: null,
      },
    },
  );
  if (paused.modifiedCount === 1) {
    await releaseWorkflowLock(lock, claimToken);
  } else {
    await cleanupLostCoordination({
      schedule,
      claimToken,
      claimedBy,
      coordinationEpoch,
      occurrence,
      execution,
      lock,
    });
  }
}

async function reserveActionDispatch(
  schedule,
  claimToken,
  claimedBy,
  coordinationEpoch,
  occurrence,
  execution,
  nodeId,
) {
  const reservationId = randomBytes(16).toString("hex");
  const reserved = await Schedule.findOneAndUpdate(
    {
      _id: schedule._id,
      ownerId: schedule.ownerId,
      workflowId: schedule.workflowId,
      version: schedule.version,
      claimToken,
      claimedBy,
      coordinationEpoch,
      coordinationState: "idle",
      runningOccurrenceId: occurrence._id,
    },
    {
      $set: {
        dispatchReservation: {
          reservationId,
          scheduleId: schedule._id,
          occurrenceId: occurrence._id,
          executionId: execution._id,
          claimToken,
          claimedBy,
          scheduleVersion: schedule.version,
          coordinationEpoch,
          nodeId,
          reservedAt: new Date(),
        },
      },
    },
    { returnDocument: "after" },
  );
  return reserved ? { reservationId } : null;
}

export async function claimSchedule(now) {
  if (!schedulerAcceptingClaims) {
    return null;
  }
  const claimedBy = randomBytes(16).toString("hex");
  const claimToken = randomBytes(32).toString("hex");
  const leaseExpiresAt = new Date(now.getTime() + SCHEDULER_LEASE_MS);
  return Schedule.findOneAndUpdate(
    {
      status: "active",
      coordinationState: "idle",
      nextRunAt: { $lte: now },
      $and: [
        {
          $or: [
            { runningOccurrenceId: null },
            { runningOccurrenceId: { $exists: false } },
          ],
        },
        {
          $or: [
            { leaseExpiresAt: null },
            { leaseExpiresAt: { $exists: false } },
            { leaseExpiresAt: { $lte: now } },
          ],
        },
      ],
    },
    {
      $set: {
        active: true,
        claimedBy,
        claimToken,
        claimedAt: now,
        leaseExpiresAt,
        dispatchReservation: null,
        pendingFence: null,
      },
      $inc: { coordinationEpoch: 1 },
    },
    { sort: { nextRunAt: 1 }, returnDocument: "after" },
  );
}

async function markUncertainFromLeaseLoss(
  execution,
  occurrence,
  claimToken,
  lockGeneration,
  recoveryToken,
  recoveryGeneration,
) {
  const currentExecution = execution?._id
    ? await Execution.findById(execution._id).lean()
    : null;
  if (currentExecution?.status === "Success" || currentExecution?.status === "Failed") {
    await ScheduledOccurrence.updateOne(
      {
        _id: occurrence._id,
        claimToken,
        scheduleVersion: occurrence.scheduleVersion,
      },
      {
        $set: {
          status: currentExecution.status === "Success" ? "completed" : "failed",
          leaseExpiresAt: null,
        },
      },
    );
    return;
  }
  if (currentExecution?.status === "Running" && currentExecution.actionsStarted === false) {
    const update = await Execution.updateOne(
      {
        _id: execution._id,
        occurrenceId: occurrence._id,
        status: "Running",
        actionsStarted: false,
        lockOwnerToken: claimToken,
        lockGeneration,
        ...(currentExecution.coordinationEpoch != null
          ? { coordinationEpoch: currentExecution.coordinationEpoch }
          : {}),
        coordinationState: "idle",
      },
      {
        $set: {
          status: "Failed",
          error: {
            code: "EXECUTION_INTERRUPTED_BEFORE_ACTION",
            message: "Execution ended before any action could run",
          },
          completedAt: new Date(),
        },
      },
    );
    if (update.modifiedCount === 1) {
      await ScheduledOccurrence.updateOne(
        {
          _id: occurrence._id,
          claimToken,
          scheduleVersion: occurrence.scheduleVersion,
        },
        { $set: { status: "failed", leaseExpiresAt: null } },
      );
      return;
    }
  }
  if (!execution?._id) {
    await ScheduledOccurrence.updateOne(
      {
        _id: occurrence._id,
        claimToken,
        scheduleVersion: occurrence.scheduleVersion,
      },
      { $set: { status: "failed", leaseExpiresAt: null } },
    );
    return;
  }
  const executionFilter = {
    _id: execution._id,
    occurrenceId: occurrence._id,
    status: "Running",
  };
  if (currentExecution?.lockOwnerToken && currentExecution.lockGeneration != null) {
    executionFilter.lockOwnerToken = claimToken;
    executionFilter.lockGeneration = lockGeneration;
  }
  if (currentExecution?.coordinationEpoch != null) {
    executionFilter.coordinationEpoch = currentExecution.coordinationEpoch;
  }
  executionFilter.coordinationState = "idle";
  await Execution.updateOne(
    executionFilter,
    {
      $set: {
        status: "Uncertain",
        error: {
          code: "EXECUTION_LEASE_LOST",
          message: "Scheduled execution ownership expired",
        },
        completedAt: new Date(),
        lockOwnerToken: recoveryToken,
        lockGeneration: recoveryGeneration,
      },
    },
  );
  await ScheduledOccurrence.updateOne(
    {
      _id: occurrence._id,
      claimToken,
      scheduleVersion: occurrence.scheduleVersion,
    },
    { $set: { status: "uncertain", leaseExpiresAt: null } },
  );
}

async function processClaimedSchedule(schedule) {
  const intendedAt = new Date(schedule.nextRunAt);
  const claimToken = schedule.claimToken;
  const claimedBy = schedule.claimedBy;
  const coordinationEpoch = schedule.coordinationEpoch ?? 0;
  const coordinationState = schedule.coordinationState || "idle";
  let stale = false;
  let leaseTimer = null;
  let currentLock = null;

  const claimedSchedule = await scheduleStillClaimed(
    schedule,
    claimToken,
    claimedBy,
    coordinationEpoch,
  );
  if (!claimedSchedule) {
    return;
  }

  const occurrenceResult = await createOrFindOccurrence(
    schedule,
    intendedAt,
    claimToken,
  );
  if (!occurrenceResult?.occurrence) {
    await cleanupFinishedSchedule(schedule, claimToken);
    return;
  }
  const { occurrence, created } = occurrenceResult;
  const coordinatedOccurrence = await scheduleStillClaimed(
    schedule,
    claimToken,
    claimedBy,
    coordinationEpoch,
  );
  if (!coordinatedOccurrence) {
    return;
  }
  if (!created && ["claimed", "running"].includes(occurrence.status)) {
    await cleanupFinishedSchedule(schedule, claimToken);
    return;
  }

  if (["completed", "failed", "uncertain", "skipped"].includes(occurrence.status)) {
    await advanceSchedule(schedule, claimToken, new Date());
    return;
  }

  currentLock = await acquireWorkflowLock(
    schedule.workflowId,
    schedule.ownerId,
    claimToken,
    new Date(),
  );
  if (!currentLock) {
    await ScheduledOccurrence.updateOne(
      { _id: occurrence._id, claimToken },
      { $set: { status: "skipped", leaseExpiresAt: null } },
    );
    await advanceSchedule(schedule, claimToken, new Date());
    return;
  }

  const lockCoordination = await scheduleStillClaimed(
    schedule,
    claimToken,
    claimedBy,
    coordinationEpoch,
  );
  if (!lockCoordination) {
    await cleanupLostCoordination({
      schedule,
      claimToken,
      claimedBy,
      coordinationEpoch,
      occurrence,
      execution: null,
      lock: currentLock,
    });
    return;
  }

  const runningUpdate = await Schedule.updateOne(
    {
      _id: schedule._id,
      ownerId: schedule.ownerId,
      workflowId: schedule.workflowId,
      version: schedule.version,
      claimToken,
      claimedBy,
      coordinationEpoch,
      coordinationState: "idle",
      status: "active",
      $and: [
        {
          $or: [
            { runningOccurrenceId: null },
            { runningOccurrenceId: { $exists: false } },
          ],
        },
      ],
    },
    { $set: { runningOccurrenceId: occurrence._id } },
  );
  if (runningUpdate.modifiedCount !== 1) {
    await cleanupLostCoordination({
      schedule,
      claimToken,
      claimedBy,
      coordinationEpoch,
      occurrence,
      execution: null,
      lock: currentLock,
    });
    return;
  }

  const pointerCoordination = await scheduleStillClaimed(
    schedule,
    claimToken,
    claimedBy,
    coordinationEpoch,
  );
  if (!pointerCoordination || pointerCoordination.runningOccurrenceId?.toString() !== occurrence._id.toString()) {
    await cleanupLostCoordination({
      schedule,
      claimToken,
      claimedBy,
      coordinationEpoch,
      occurrence,
      execution: null,
      lock: currentLock,
    });
    return;
  }

  const workflow = await Workflow.findOne({
    _id: schedule.workflowId,
    ownerId: schedule.ownerId,
    companyId: schedule.companyId || null,
  });
  if (!workflow) {
    await ScheduledOccurrence.updateOne(
      { _id: occurrence._id, claimToken },
      { $set: { status: "failed", leaseExpiresAt: null } },
    );
    await releaseWorkflowLock(currentLock, claimToken);
    await cleanupFinishedSchedule(schedule, claimToken);
    return;
  }

  if (
    schedule.companyId &&
    !(await Company.exists({
      _id: schedule.companyId,
      status: "active",
    }))
  ) {
    await pauseSuspendedCompanySchedule({
      schedule,
      claimToken,
      claimedBy,
      coordinationEpoch,
      occurrence,
      lock: currentLock,
    });
    return;
  }

  if (!isScheduleWorkflowValid(workflow)) {
    try {
      await ScheduledOccurrence.updateOne(
        {
          _id: occurrence._id,
          claimToken,
          scheduleVersion: occurrence.scheduleVersion,
          claimedBy,
          coordinationEpoch,
          coordinationState: "idle",
          status: { $in: ["claimed", "running"] },
        },
        { $set: { status: "failed", leaseExpiresAt: null } },
      );
      await reconcileOccurrenceSchedulePointer(occurrence);
    } finally {
      await releaseWorkflowLock(currentLock, claimToken);
    }
    return;
  }

  let execution = await Execution.findOne({ occurrenceId: occurrence._id });
  if (!execution) {
    const snapshot = getWorkflowSnapshot(workflow);
    execution = await Execution.create({
      workflowId: workflow._id,
      ownerId: schedule.ownerId,
      companyId: schedule.companyId || null,
      triggerType: "schedule",
      status: "Running",
      scheduleId: schedule._id,
      occurrenceId: occurrence._id,
      scheduledFor: intendedAt,
      scheduleTimezone: schedule.timezone,
      scheduleVersion: schedule.version,
      actionsStarted: false,
      claimedBy,
      coordinationEpoch,
      coordinationState: "idle",
      lockOwnerToken: claimToken,
      lockGeneration: currentLock.generation,
      snapshot:
        typeof snapshot === "string"
          ? getWorkflowSnapshot({
              name: workflow.name,
              nodes: [],
              edges: [],
            })
          : snapshot,
    });
  } else {
    await Execution.updateOne(
      {
        _id: execution._id,
        occurrenceId: occurrence._id,
        status: "Running",
      },
      {
        $set: {
          scheduleId: schedule._id,
          scheduleTimezone: schedule.timezone,
          scheduleVersion: schedule.version,
          claimedBy,
          coordinationEpoch,
          coordinationState: "idle",
          lockOwnerToken: claimToken,
          lockGeneration: currentLock.generation,
        },
      },
    );
  }

  const executionCoordination = await scheduleStillClaimed(
    schedule,
    claimToken,
    claimedBy,
    coordinationEpoch,
  );
  if (
    !executionCoordination ||
    executionCoordination.runningOccurrenceId?.toString() !== occurrence._id.toString()
  ) {
    await cleanupLostCoordination({
      schedule,
      claimToken,
      claimedBy,
      coordinationEpoch,
      occurrence,
      execution,
      lock: currentLock,
    });
    return;
  }

  const runningOccurrence = await ScheduledOccurrence.updateOne(
    {
      _id: occurrence._id,
      scheduleId: schedule._id,
      ownerId: schedule.ownerId,
      workflowId: schedule.workflowId,
      claimToken,
      claimedBy,
      scheduleVersion: schedule.version,
      coordinationEpoch,
      coordinationState: "idle",
      status: "claimed",
    },
    { $set: { status: "running", executionId: execution._id } },
  );
  if (runningOccurrence.modifiedCount !== 1) {
    await cleanupLostCoordination({
      schedule,
      claimToken,
      claimedBy,
      coordinationEpoch,
      occurrence,
      execution,
      lock: currentLock,
    });
    return;
  }
  const runningCoordination = await scheduleStillClaimed(
    schedule,
    claimToken,
    claimedBy,
    coordinationEpoch,
  );
  if (
    !runningCoordination ||
    runningCoordination.runningOccurrenceId?.toString() !== occurrence._id.toString()
  ) {
    await cleanupLostCoordination({
      schedule,
      claimToken,
      claimedBy,
      coordinationEpoch,
      occurrence,
      execution,
      lock: currentLock,
    });
    return;
  }

  if (
    schedule.companyId &&
    execution.actionsStarted === false &&
    !(await Company.exists({
      _id: schedule.companyId,
      status: "active",
    }))
  ) {
    await pauseSuspendedCompanySchedule({
      schedule,
      claimToken,
      claimedBy,
      coordinationEpoch,
      occurrence,
      lock: currentLock,
      execution,
    });
    return;
  }

  activeExecutions.set(execution._id.toString(), {
    execution,
    occurrence,
    schedule,
    lock: currentLock,
    claimToken,
  });

  let leaseExpiresAt = new Date(Date.now() + SCHEDULER_LEASE_MS);
  const renewLease = async () => {
    if (stale || leaseExpiresAt <= new Date()) {
      stale = true;
      return;
    }
    const now = new Date();
    const lockRenewed = await renewWorkflowLock(
      currentLock,
      claimToken,
      now,
    );
    if (!lockRenewed) {
      stale = true;
      return;
    }
    currentLock = lockRenewed;
    const activeExecution = activeExecutions.get(execution._id.toString());
    if (activeExecution) {
      activeExecution.lock = currentLock;
    }
    const scheduleRenewed = await Schedule.findOneAndUpdate(
      {
        _id: schedule._id,
        claimToken,
        claimedBy: schedule.claimedBy,
        version: schedule.version,
        coordinationEpoch,
        coordinationState: "idle",
        runningOccurrenceId: occurrence._id,
        status: { $in: ["active", "paused", "cancelled"] },
      },
      { $set: { leaseExpiresAt: new Date(now.getTime() + SCHEDULER_LEASE_MS) } },
      { returnDocument: "after" },
    );
    if (!scheduleRenewed) {
      stale = true;
      return;
    }
    const occurrenceRenewed = await ScheduledOccurrence.updateOne(
      {
        _id: occurrence._id,
        claimToken,
        scheduleVersion: schedule.version,
        claimedBy,
        coordinationEpoch,
        coordinationState: "idle",
        status: { $in: ["claimed", "running"] },
      },
      {
        $set: {
          leaseExpiresAt: new Date(now.getTime() + SCHEDULER_LEASE_MS),
        },
      },
    );
    if (occurrenceRenewed.modifiedCount !== 1) {
      stale = true;
      return;
    }
    leaseExpiresAt = new Date(now.getTime() + SCHEDULER_LEASE_MS);
  };

  leaseTimer = setInterval(() => {
    void renewLease().catch((error) => {
      stale = true;
      console.error("Scheduled execution lease renewal failed:", error);
    });
  }, SCHEDULER_RENEW_INTERVAL_MS);
  leaseTimer.unref?.();

  const isStale = () =>
    stale ||
    leaseExpiresAt <= new Date();

  let executionMayHaveSideEffects = false;
  let outcomeNeedsRecovery = false;
  try {
    await executeWorkflow({
      workflow,
      execution,
      triggerInput: {},
      triggerType: "schedule",
      isStale,
      onActionStart: async (node) => {
        await renewLease();
        if (isStale()) {
          throw new Error("Scheduled execution ownership was lost");
        }
        const reservation = await reserveActionDispatch(
          schedule,
          claimToken,
          claimedBy,
          coordinationEpoch,
          occurrence,
          execution,
          node?.id || null,
        );
        if (!reservation) {
          stale = true;
          throw new Error("Scheduled execution lost coordination before dispatch");
        }
        const update = await Execution.updateOne(
          {
            _id: execution._id,
            occurrenceId: occurrence._id,
            status: "Running",
            claimedBy,
            coordinationEpoch,
            coordinationState: "idle",
            lockOwnerToken: claimToken,
            lockGeneration: currentLock.generation,
            scheduleVersion: schedule.version,
          },
          {
            $set: {
              actionsStarted: true,
              dispatchReservationId: reservation.reservationId,
            },
          },
        );
        if (update.modifiedCount !== 1) {
          stale = true;
          throw new Error("Scheduled execution ownership was lost");
        }
        const dispatchCoordination = await scheduleStillClaimed(
          schedule,
          claimToken,
          claimedBy,
          coordinationEpoch,
        );
        if (
          !dispatchCoordination ||
          dispatchCoordination.runningOccurrenceId?.toString() !== occurrence._id.toString() ||
          dispatchCoordination.dispatchReservation?.reservationId !== reservation.reservationId
        ) {
          stale = true;
          throw new Error("Scheduled execution fencing won before dispatch");
        }
        executionMayHaveSideEffects = true;
      },
      persistExecutionUpdate: async (inMemoryExecution) => {
        if (isStale()) {
          return false;
        }
        const update = await Execution.updateOne(
          {
            _id: inMemoryExecution._id,
            occurrenceId: occurrence._id,
            triggerType: "schedule",
            lockOwnerToken: claimToken,
            lockGeneration: currentLock.generation,
            scheduleVersion: schedule.version,
            claimedBy,
            coordinationEpoch,
            coordinationState: "idle",
          },
          {
            $set: {
              status: inMemoryExecution.status,
              input: inMemoryExecution.input,
              result: inMemoryExecution.result,
              error: inMemoryExecution.error,
              nodeLogs: inMemoryExecution.nodeLogs,
              snapshot: inMemoryExecution.snapshot,
              startedAt: inMemoryExecution.startedAt,
              completedAt: inMemoryExecution.completedAt,
              durationMs: inMemoryExecution.durationMs,
            },
          },
        );
        if (update.modifiedCount !== 1) {
          stale = true;
          return false;
        }
        return true;
      },
    });
  } catch (error) {
    console.error("Scheduled execution persistence failed:", error);
    let persistedExecution;
    try {
      persistedExecution = await Execution.findById(execution._id).lean();
    } catch (readError) {
      console.error("Could not inspect scheduled execution outcome:", readError);
      outcomeNeedsRecovery = true;
    }

    if (
      persistedExecution?.status === "Success" ||
      persistedExecution?.status === "Failed" ||
      persistedExecution?.status === "Uncertain"
    ) {
      execution.status = persistedExecution.status;
    } else if (persistedExecution && !outcomeNeedsRecovery) {
      const completedAt = new Date();
      const terminalStatus = executionMayHaveSideEffects
        ? "Uncertain"
        : "Failed";
      const terminalError = executionMayHaveSideEffects
        ? {
            code: "EXECUTION_OUTCOME_UNKNOWN",
            message: "Execution persistence failed after an action may have run",
          }
        : {
            code: "EXECUTION_PERSISTENCE_FAILED",
            message: "Execution failed before any action could run",
          };
      const update = await Execution.updateOne(
        {
          _id: execution._id,
          occurrenceId: occurrence._id,
          status: "Running",
          lockOwnerToken: claimToken,
          lockGeneration: currentLock.generation,
          scheduleVersion: schedule.version,
        },
        {
          $set: {
            status: terminalStatus,
            error: terminalError,
            completedAt,
            durationMs: Math.max(
              0,
              completedAt.getTime() - execution.startedAt.getTime(),
            ),
          },
        },
      );
      if (update.modifiedCount === 1) {
        execution.status = terminalStatus;
      } else {
        outcomeNeedsRecovery = true;
      }
    } else {
      outcomeNeedsRecovery = true;
    }

    if (!outcomeNeedsRecovery && execution.status !== "Running") {
      const occurrenceStatus =
        execution.status === "Success"
          ? "completed"
          : execution.status === "Failed"
            ? "failed"
            : "uncertain";
      const update = await ScheduledOccurrence.updateOne(
        {
          _id: occurrence._id,
          claimToken,
          scheduleVersion: occurrence.scheduleVersion,
          claimedBy,
          coordinationEpoch,
          coordinationState: "idle",
          status: { $in: ["claimed", "running"] },
        },
        { $set: { status: occurrenceStatus, leaseExpiresAt: null } },
      );
      if (update.modifiedCount !== 1) {
        outcomeNeedsRecovery = true;
      }
    }
  } finally {
    clearInterval(leaseTimer);
    activeExecutions.delete(execution._id.toString());
  }

  if (isStale()) {
    const recoveryToken = randomBytes(32).toString("hex");
    const recoveryLock = await takeoverExpiredWorkflowLock(
      currentLock,
      recoveryToken,
      new Date(),
    );
    if (recoveryLock) {
      await markUncertainFromLeaseLoss(
        execution,
        occurrence,
        claimToken,
        currentLock.generation,
        recoveryToken,
        recoveryLock.generation,
      );
      await reconcileOccurrenceSchedulePointer(occurrence);
      outcomeNeedsRecovery = true;
    } else {
      outcomeNeedsRecovery = true;
    }
  } else if (
    execution.status === "Success" ||
    execution.status === "Failed" ||
    execution.status === "Uncertain"
  ) {
    const occurrenceStatus =
      execution.status === "Success"
        ? "completed"
        : execution.status === "Failed"
          ? "failed"
          : "uncertain";
    await ScheduledOccurrence.updateOne(
      {
        _id: occurrence._id,
        claimToken,
        scheduleVersion: occurrence.scheduleVersion,
        claimedBy,
        coordinationEpoch,
        coordinationState: "idle",
        status: { $in: ["claimed", "running"] },
      },
      { $set: { status: occurrenceStatus, leaseExpiresAt: null } },
    );
  } else {
    outcomeNeedsRecovery = true;
  }

  if (outcomeNeedsRecovery) {
    return;
  }
  if (!isStale()) {
    await releaseWorkflowLock(currentLock, claimToken);
  }

  const currentSchedule = await Schedule.findById(schedule._id).lean();
  if (!currentSchedule) {
    return;
  }
  if (currentSchedule.status === "active") {
    await advanceSchedule(schedule, claimToken, new Date());
  } else {
    await cleanupFinishedSchedule(schedule, claimToken);
  }
}

export async function reconcilePendingFences(scheduleId = null) {
  const query = {
    coordinationState: "fencing",
    pendingFence: { $ne: null },
  };
  if (scheduleId) {
    query._id = scheduleId;
  }
  const schedules = await Schedule.find(query).lean();
  for (const schedule of schedules) {
    const fence = schedule.pendingFence;
    if (!fence?.fenceId) {
      continue;
    }
    let occurrence = null;
    if (fence.occurrenceId) {
      occurrence = await ScheduledOccurrence.findOne({
        _id: fence.occurrenceId,
        scheduleId: schedule._id,
        claimToken: fence.claimToken,
        scheduleVersion: fence.scheduleVersion,
        coordinationEpoch: fence.coordinationEpoch,
      });
    }
    if (!occurrence && fence.claimToken) {
      occurrence = await ScheduledOccurrence.findOne({
        scheduleId: schedule._id,
        claimToken: fence.claimToken,
        scheduleVersion: fence.scheduleVersion,
        coordinationEpoch: fence.coordinationEpoch,
      }).sort({ createdAt: -1 });
    }

    let execution = null;
    if (fence.executionId) {
      execution = await Execution.findById(fence.executionId);
    } else if (occurrence?.executionId) {
      execution = await Execution.findById(occurrence.executionId);
    } else if (occurrence?._id) {
      execution = await Execution.findOne({ occurrenceId: occurrence._id });
    }

    let executionStatus = null;
    let occurrenceStatus = null;
    let reasonCode = null;

    if (execution?.status === "Success" || execution?.status === "Failed") {
      executionStatus = execution.status;
      occurrenceStatus =
        execution.status === "Success" ? "completed" : "failed";
    } else if (execution?.status === "Running") {
      const ambiguous =
        execution.actionsStarted === true ||
        execution.dispatchReservationId != null ||
        fence.dispatchReservation != null;
      if (ambiguous) {
        executionStatus = "Uncertain";
        occurrenceStatus = "uncertain";
        reasonCode = fence.dispatchReservation
          ? "SCHEDULE_EDIT_AFTER_DISPATCH_RESERVATION"
          : "SCHEDULE_EDIT_FENCED";
        await Execution.updateOne(
          {
            _id: execution._id,
            occurrenceId: occurrence?._id || execution.occurrenceId,
            status: "Running",
            scheduleVersion: fence.scheduleVersion,
            coordinationEpoch: fence.coordinationEpoch,
            ...(fence.claimToken
              ? { lockOwnerToken: fence.claimToken }
              : {}),
            ...(fence.lockGeneration != null
              ? { lockGeneration: fence.lockGeneration }
              : {}),
          },
          {
            $set: {
              status: "Uncertain",
              coordinationState: "fencing",
              error: {
                code: reasonCode,
                message:
                  reasonCode === "SCHEDULE_EDIT_AFTER_DISPATCH_RESERVATION"
                    ? "Schedule recurrence changed after external action dispatch was reserved"
                    : "Schedule recurrence changed while execution was active",
              },
              completedAt: new Date(),
              lockOwnerToken: null,
              lockGeneration: null,
            },
          },
        );
      } else {
        executionStatus = "Failed";
        occurrenceStatus = "failed";
        reasonCode = "SCHEDULE_EDIT_FENCED_BEFORE_ACTION";
        await Execution.updateOne(
          {
            _id: execution._id,
            occurrenceId: occurrence?._id || execution.occurrenceId,
            status: "Running",
            scheduleVersion: fence.scheduleVersion,
            coordinationEpoch: fence.coordinationEpoch,
            ...(fence.claimToken
              ? { lockOwnerToken: fence.claimToken }
              : {}),
            ...(fence.lockGeneration != null
              ? { lockGeneration: fence.lockGeneration }
              : {}),
          },
          {
            $set: {
              status: "Failed",
              coordinationState: "fencing",
              error: {
                code: reasonCode,
                message: "Schedule recurrence changed before execution dispatch",
              },
              completedAt: new Date(),
              lockOwnerToken: null,
              lockGeneration: null,
            },
          },
        );
      }
    } else if (occurrence) {
      executionStatus = null;
      occurrenceStatus = "failed";
      reasonCode = "SCHEDULE_EDIT_FENCED_BEFORE_EXECUTION";
    }

    if (occurrence && occurrenceStatus) {
      await ScheduledOccurrence.updateOne(
        {
          _id: occurrence._id,
          scheduleId: schedule._id,
          claimToken: fence.claimToken,
          scheduleVersion: fence.scheduleVersion,
          coordinationEpoch: fence.coordinationEpoch,
          status: { $in: ["pending", "claimed", "running"] },
        },
        {
          $set: {
            status: occurrenceStatus,
            coordinationState: "fencing",
            leaseExpiresAt: null,
          },
        },
      );
    }

    if (fence.claimToken && fence.lockGeneration != null) {
      await releaseWorkflowLock(
        {
          workflowId: schedule.workflowId,
          ownerToken: fence.claimToken,
          generation: fence.lockGeneration,
        },
        fence.claimToken,
      );
    } else if (fence.claimToken) {
      const lock = await WorkflowExecutionLock.findOne({
        workflowId: schedule.workflowId,
        ownerToken: fence.claimToken,
      });
      if (lock) {
        await releaseWorkflowLock(lock, fence.claimToken);
      }
    }

    await Schedule.updateOne(
      {
        _id: schedule._id,
        coordinationState: "fencing",
        "pendingFence.fenceId": fence.fenceId,
      },
      {
        $set: {
          coordinationState: "idle",
          runningOccurrenceId: null,
          claimedBy: null,
          claimToken: null,
          claimedAt: null,
          leaseExpiresAt: null,
          dispatchReservation: null,
          pendingFence: {
            ...fence,
            status: "completed",
            executionId: execution?._id || fence.executionId || null,
            occurrenceId: occurrence?._id || fence.occurrenceId || null,
            executionStatus,
            occurrenceStatus,
            reasonCode,
            reconciledAt: new Date(),
          },
        },
      },
    );
  }
  if (scheduleId) {
    return Schedule.findById(scheduleId).lean();
  }
  return null;
}

export async function recoverExpiredSchedulerState() {
  const now = new Date();
  await reconcilePendingFences();

  const expiredLocks = await WorkflowExecutionLock.find({
    ownerToken: { $ne: null },
    expiresAt: { $lte: now },
  }).lean();

  for (const lock of expiredLocks) {
    if (!schedulerAcceptingClaims) {
      break;
    }
    const recoveryToken = randomBytes(32).toString("hex");
    const recoveryLock = await takeoverExpiredWorkflowLock(
      lock,
      recoveryToken,
      now,
    );
    if (!recoveryLock) {
      continue;
    }
    let retainRecoveryLock = false;
    try {
      const occurrences = await ScheduledOccurrence.find({
        claimToken: lock.ownerToken,
        status: { $in: ["claimed", "running"] },
      }).lean();
      for (const occurrence of occurrences) {
        const execution = occurrence.executionId
          ? await Execution.findById(occurrence.executionId)
          : await Execution.findOne({ occurrenceId: occurrence._id });
        if (execution?.status === "Success" || execution?.status === "Failed") {
          await ScheduledOccurrence.updateOne(
            { _id: occurrence._id, claimToken: lock.ownerToken },
            {
              $set: {
                status: execution.status === "Success" ? "completed" : "failed",
                leaseExpiresAt: null,
              },
            },
          );
        } else {
          retainRecoveryLock = Boolean(
            execution && execution.actionsStarted !== false,
          );
          await markUncertainFromLeaseLoss(
            execution || { _id: null },
            occurrence,
            lock.ownerToken,
            lock.generation,
            recoveryToken,
            recoveryLock.generation,
          );
        }
        await reconcileOccurrenceSchedulePointer(occurrence);
      }
    } finally {
      if (!retainRecoveryLock) {
        await releaseWorkflowLock(recoveryLock, recoveryToken);
      }
    }
  }

  const orphaned = await ScheduledOccurrence.find({
    status: { $in: ["pending", "claimed", "running"] },
    $or: [
      { leaseExpiresAt: { $lte: now } },
      { leaseExpiresAt: null },
      { leaseExpiresAt: { $exists: false } },
    ],
  });
  for (const occurrence of orphaned) {
    if (!schedulerAcceptingClaims) {
      break;
    }
    const liveLock = await WorkflowExecutionLock.findOne({
      workflowId: occurrence.workflowId,
      ownerToken: { $ne: null },
      expiresAt: { $gt: now },
    }).lean();
    if (liveLock) {
      continue;
    }
    const schedule = await Schedule.findOne({
      _id: occurrence.scheduleId,
      claimToken: occurrence.claimToken,
    }).lean();
    if (schedule?.leaseExpiresAt > now) {
      continue;
    }
    const execution = occurrence.executionId
      ? await Execution.findById(occurrence.executionId)
      : await Execution.findOne({ occurrenceId: occurrence._id });
    if (execution?.status === "Success" || execution?.status === "Failed") {
      await ScheduledOccurrence.updateOne(
        { _id: occurrence._id, claimToken: occurrence.claimToken },
        {
          $set: {
            status: execution.status === "Success" ? "completed" : "failed",
            leaseExpiresAt: null,
          },
        },
      );
        await reconcileOccurrenceSchedulePointer(occurrence);
    } else {
      const lock = await WorkflowExecutionLock.findOne({
        workflowId: occurrence.workflowId,
        ownerToken: occurrence.claimToken,
      });
      const recoveryToken = randomBytes(32).toString("hex");
      const recoveryLock = lock
        ? await takeoverExpiredWorkflowLock(lock, recoveryToken, now)
        : await acquireWorkflowLock(
            occurrence.workflowId,
            occurrence.ownerId,
            recoveryToken,
            now,
          );
      if (!recoveryLock) {
        continue;
      }
      let retainRecoveryLock = false;
      try {
        retainRecoveryLock = Boolean(
          execution && execution.actionsStarted !== false,
        );
        await markUncertainFromLeaseLoss(
          execution,
          occurrence,
          occurrence.claimToken,
          execution?.lockGeneration ?? lock?.generation ?? recoveryLock.generation,
          recoveryToken,
          recoveryLock.generation,
        );
        await reconcileOccurrenceSchedulePointer(occurrence);
      } finally {
        if (!retainRecoveryLock) {
          await releaseWorkflowLock(recoveryLock, recoveryToken);
        }
      }
    }
  }

  const schedulesWithPointers = await Schedule.find({
    runningOccurrenceId: { $type: "objectId" },
  }).lean();
  for (const schedule of schedulesWithPointers) {
    if (!schedulerAcceptingClaims) {
      break;
    }
    const liveLock = await WorkflowExecutionLock.findOne({
      workflowId: schedule.workflowId,
      ownerToken: { $ne: null },
      expiresAt: { $gt: now },
    }).lean();
    if (liveLock) {
      continue;
    }
    const occurrence = await ScheduledOccurrence.findOne({
      _id: schedule.runningOccurrenceId,
      scheduleId: schedule._id,
      claimToken: schedule.claimToken,
    }).lean();
    if (!occurrence) {
      const set = {
        runningOccurrenceId: null,
        claimedBy: null,
        claimToken: null,
        claimedAt: null,
        leaseExpiresAt: null,
      };
      const update = { $set: set };
      if (schedule.status === "active") {
        set.status = "paused";
        set.active = false;
        set.pauseReason = "Schedule occurrence could not be recovered";
        update.$inc = { version: 1 };
      }
      await Schedule.updateOne(
        {
          _id: schedule._id,
          version: schedule.version,
          claimToken: schedule.claimToken,
          runningOccurrenceId: schedule.runningOccurrenceId,
        },
        update,
      );
      continue;
    }
    const pauseReason = await getInvalidScheduleTriggerReason(schedule);
    if (["claimed", "running", "pending"].includes(occurrence.status)) {
      if (pauseReason) {
        await recoverInvalidSchedulePointer(
          schedule,
          occurrence,
          pauseReason,
          now,
        );
      }
      continue;
    }
    await reconcileSchedulePointer(schedule, occurrence, pauseReason);
  }
}

export async function processDueSchedules(now = new Date()) {
  if (schedulerRunning) {
    return;
  }
  schedulerRunning = true;
  try {
    for (let index = 0; index < SCHEDULER_BATCH_SIZE; index += 1) {
      if (!schedulerAcceptingClaims) {
        break;
      }
      const schedule = await claimSchedule(now);
      if (!schedule) {
        break;
      }
      await processClaimedSchedule(schedule);
    }
  } finally {
    schedulerRunning = false;
  }
}

export async function recoverSchedulerState() {
  if (!schedulerAcceptingClaims) {
    return;
  }
  await recoverExpiredSchedulerState();
  if (!schedulerAcceptingClaims) {
    return;
  }
  await processDueSchedules();
}

export function startScheduler() {
  if (schedulerTimer) {
    return;
  }
  schedulerAcceptingClaims = true;
  void runSchedulerCycle();
  schedulerTimer = setInterval(() => {
    void runSchedulerCycle();
  }, SCHEDULER_POLL_INTERVAL_MS);
  schedulerTimer.unref?.();
}

function runSchedulerCycle() {
  const cycle = recoverSchedulerState().catch((error) => {
    console.error("Scheduler cycle failed:", error);
  });
  schedulerCycles.add(cycle);
  void cycle.then(() => schedulerCycles.delete(cycle));
  return cycle;
}

export async function stopScheduler() {
  schedulerAcceptingClaims = false;
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  while (schedulerCycles.size > 0) {
    await Promise.all([...schedulerCycles]);
  }
}

export async function waitForActiveExecutions(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (activeExecutions.size > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return activeExecutions.size;
}

export async function markActiveExecutionsUncertain() {
  const entries = [...activeExecutions.values()];
  for (const entry of entries) {
    const recoveryToken = randomBytes(32).toString("hex");
    const recoveryLock = await fenceActiveWorkflowLockForShutdown(
      entry.lock,
      recoveryToken,
      new Date(),
    );
    if (recoveryLock) {
      await markUncertainFromLeaseLoss(
        entry.execution,
        entry.occurrence,
        entry.claimToken,
        entry.lock.generation,
        recoveryToken,
        recoveryLock.generation,
      );
    }
  }
  activeExecutions.clear();
}

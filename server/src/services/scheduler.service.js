import { randomBytes } from "node:crypto";

import Execution from "../models/execution.model.js";
import Schedule from "../models/schedule.model.js";
import ScheduledOccurrence from "../models/scheduled-occurrence.model.js";
import Workflow from "../models/workflow.model.js";
import WorkflowExecutionLock from "../models/workflow-execution-lock.model.js";
import {
  SCHEDULER_BATCH_SIZE,
  SCHEDULER_LEASE_MS,
  SCHEDULER_POLL_INTERVAL_MS,
  SCHEDULER_RENEW_INTERVAL_MS,
} from "../config/scheduler.config.js";
import { executeWorkflow } from "./execution.service.js";
import { calculateNextRun } from "./schedule-recurrence.service.js";

let schedulerTimer = null;
let schedulerRunning = false;
const activeExecutions = new Map();

function uniqueKey(scheduleId, intendedAt) {
  return `${scheduleId}:${intendedAt.toISOString()}`;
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

async function pauseInvalidSchedule(schedule, claimToken, error) {
  await Schedule.updateOne(
    {
      _id: schedule._id,
      version: schedule.version,
      claimToken,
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
  try {
    const occurrence = await ScheduledOccurrence.create({
      scheduleId: schedule._id,
      ownerId: schedule.ownerId,
      workflowId: schedule.workflowId,
      intendedAt,
      uniqueKey: key,
      scheduleVersion: schedule.version,
      status: "claimed",
      claimToken,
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
    });
    return { occurrence, created: false };
  }
}

export async function claimSchedule(now) {
  const claimedBy = randomBytes(16).toString("hex");
  const claimToken = randomBytes(32).toString("hex");
  const leaseExpiresAt = new Date(now.getTime() + SCHEDULER_LEASE_MS);
  return Schedule.findOneAndUpdate(
    {
      status: "active",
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
      },
    },
    { sort: { nextRunAt: 1 }, returnDocument: "after" },
  );
}

async function markUncertainFromLeaseLoss(execution, occurrence, claimToken) {
  const currentExecution = execution?._id
    ? await Execution.findById(execution._id)
    : null;
  if (currentExecution?.status === "Success" || currentExecution?.status === "Failed") {
    await ScheduledOccurrence.updateOne(
      { _id: occurrence._id, claimToken },
      {
        $set: {
          status: currentExecution.status === "Success" ? "completed" : "failed",
          leaseExpiresAt: null,
        },
      },
    );
    return;
  }
  await Execution.updateOne(
    {
      _id: execution._id,
      occurrenceId: occurrence._id,
      status: "Running",
    },
    {
      $set: {
        status: "Uncertain",
        error: {
          code: "EXECUTION_LEASE_LOST",
          message: "Scheduled execution ownership expired",
        },
        completedAt: new Date(),
      },
    },
  );
  await ScheduledOccurrence.updateOne(
    { _id: occurrence._id, claimToken },
    { $set: { status: "uncertain", leaseExpiresAt: null } },
  );
}

async function processClaimedSchedule(schedule) {
  const intendedAt = new Date(schedule.nextRunAt);
  const claimToken = schedule.claimToken;
  let stale = false;
  let leaseTimer = null;
  let currentLock = null;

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

  const runningUpdate = await Schedule.updateOne(
    {
      _id: schedule._id,
      version: schedule.version,
      claimToken,
      status: "active",
    },
    { $set: { runningOccurrenceId: occurrence._id } },
  );
  if (runningUpdate.modifiedCount !== 1) {
    await releaseWorkflowLock(currentLock, claimToken);
    return;
  }

  const workflow = await Workflow.findOne({
    _id: schedule.workflowId,
    ownerId: schedule.ownerId,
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

  let execution = await Execution.findOne({ occurrenceId: occurrence._id });
  if (!execution) {
    execution = await Execution.create({
      workflowId: workflow._id,
      ownerId: schedule.ownerId,
      triggerType: "schedule",
      status: "Running",
      scheduleId: schedule._id,
      occurrenceId: occurrence._id,
      scheduledFor: intendedAt,
      scheduleTimezone: schedule.timezone,
      scheduleVersion: schedule.version,
      snapshot: {
        name: workflow.name,
        nodes: workflow.nodes,
        edges: workflow.edges,
      },
    });
  }

  await ScheduledOccurrence.updateOne(
    { _id: occurrence._id, claimToken },
    { $set: { status: "running", executionId: execution._id } },
  );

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
    const scheduleRenewed = await Schedule.findOneAndUpdate(
      {
        _id: schedule._id,
        claimToken,
        claimedBy: schedule.claimedBy,
        version: schedule.version,
        status: { $in: ["active", "paused", "cancelled"] },
      },
      { $set: { leaseExpiresAt: new Date(now.getTime() + SCHEDULER_LEASE_MS) } },
      { returnDocument: "after" },
    );
    if (!scheduleRenewed) {
      stale = true;
      return;
    }
    leaseExpiresAt = new Date(now.getTime() + SCHEDULER_LEASE_MS);
  };

  leaseTimer = setInterval(renewLease, SCHEDULER_RENEW_INTERVAL_MS);
  leaseTimer.unref?.();

  const isStale = () =>
    stale ||
    leaseExpiresAt <= new Date();

  await executeWorkflow({
    workflow,
    execution,
    triggerInput: {},
    triggerType: "schedule",
    isStale,
    persistExecutionGuard: async () => {
      if (isStale()) {
        return false;
      }
      const now = new Date();
      const lockCurrent = await WorkflowExecutionLock.findOne({
        workflowId: schedule.workflowId,
        ownerToken: claimToken,
        generation: currentLock.generation,
        expiresAt: { $gt: now },
      }).lean();
      const scheduleCurrent = await Schedule.findOne({
        _id: schedule._id,
        claimToken,
        claimedBy: schedule.claimedBy,
        version: schedule.version,
        leaseExpiresAt: { $gt: now },
      }).lean();
      return Boolean(lockCurrent && scheduleCurrent);
    },
  });

  clearInterval(leaseTimer);
  activeExecutions.delete(execution._id.toString());

  if (isStale()) {
    await markUncertainFromLeaseLoss(execution, occurrence, claimToken);
  } else if (execution.status === "Success" || execution.status === "Failed") {
    await ScheduledOccurrence.updateOne(
      { _id: occurrence._id, claimToken },
      {
        $set: {
          status: execution.status === "Success" ? "completed" : "failed",
          leaseExpiresAt: null,
        },
      },
    );
  }

  if (!isStale()) {
    await releaseWorkflowLock(currentLock, claimToken);
  }

  const currentSchedule = await Schedule.findById(schedule._id).lean();
  if (!currentSchedule) {
    return;
  }
  if (isStale()) {
    await cleanupFinishedSchedule(schedule, claimToken);
  } else if (currentSchedule.status === "active") {
    await advanceSchedule(schedule, claimToken, new Date());
  } else {
    await cleanupFinishedSchedule(schedule, claimToken);
  }
}

export async function recoverExpiredSchedulerState() {
  const now = new Date();

  const expiredLocks = await WorkflowExecutionLock.find({
    ownerToken: { $ne: null },
    expiresAt: { $lte: now },
  }).lean();

  for (const lock of expiredLocks) {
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
        await markUncertainFromLeaseLoss(
          execution || {
            _id: null,
          },
          occurrence,
          lock.ownerToken,
        );
      }
    }
    await Schedule.updateOne(
      { claimToken: lock.ownerToken, runningOccurrenceId: { $ne: null } },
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
    await releaseWorkflowLock(lock, lock.ownerToken);
  }

  const orphaned = await ScheduledOccurrence.find({
    status: { $in: ["claimed", "running"] },
  });
  for (const occurrence of orphaned) {
    if (occurrence.leaseExpiresAt && occurrence.leaseExpiresAt > now) {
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
    } else {
      await ScheduledOccurrence.updateOne(
        { _id: occurrence._id, claimToken: occurrence.claimToken },
        { $set: { status: "uncertain", leaseExpiresAt: null } },
      );
      if (execution?.status === "Running") {
        await Execution.updateOne(
          { _id: execution._id, status: "Running" },
          {
            $set: {
              status: "Uncertain",
              error: {
                code: "EXECUTION_LEASE_LOST",
                message: "Scheduled execution ownership expired",
              },
              completedAt: new Date(),
            },
          },
        );
      }
    }
  }

  const staleSchedules = await Schedule.find({
    leaseExpiresAt: { $lte: now },
  }).lean();
  for (const schedule of staleSchedules) {
    await Schedule.updateOne(
      {
        _id: schedule._id,
        version: schedule.version,
        claimToken: schedule.claimToken,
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
}

export async function processDueSchedules(now = new Date()) {
  if (schedulerRunning) {
    return;
  }
  schedulerRunning = true;
  try {
    for (let index = 0; index < SCHEDULER_BATCH_SIZE; index += 1) {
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
  await recoverExpiredSchedulerState();
  await processDueSchedules();
}

export function startScheduler() {
  if (schedulerTimer) {
    return;
  }
  void recoverSchedulerState();
  schedulerTimer = setInterval(() => {
    void processDueSchedules();
  }, SCHEDULER_POLL_INTERVAL_MS);
  schedulerTimer.unref?.();
}

export function stopScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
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
    await markUncertainFromLeaseLoss(
      entry.execution,
      entry.occurrence,
      entry.claimToken,
    );
    await releaseWorkflowLock(entry.lock, entry.claimToken);
    await cleanupFinishedSchedule(entry.schedule, entry.claimToken);
  }
  activeExecutions.clear();
}

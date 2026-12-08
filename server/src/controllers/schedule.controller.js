import Schedule from "../models/schedule.model.js";
import Workflow from "../models/workflow.model.js";
import Execution from "../models/execution.model.js";
import ScheduledOccurrence from "../models/scheduled-occurrence.model.js";
import WorkflowExecutionLock from "../models/workflow-execution-lock.model.js";
import { randomBytes } from "node:crypto";
import { httpError } from "../utils/http-error.js";
import { calculateNextRun } from "../services/schedule-recurrence.service.js";
import { validateWorkflowGraph } from "../services/graph-validation.service.js";
import { reconcilePendingFences } from "../services/scheduler.service.js";

function validateObjectId(id, code, message) {
  if (!/^[a-f\d]{24}$/i.test(id)) {
    throw httpError(404, code, message);
  }
}

function workflowNotFound() {
  return httpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
}

function scheduleNotFound() {
  return httpError(404, "SCHEDULE_NOT_FOUND", "Schedule not found");
}

function assertMutableSchedule(schedule) {
  if (["completed", "cancelled"].includes(schedule.status)) {
    throw httpError(
      409,
      "SCHEDULE_IMMUTABLE",
      "Completed or cancelled schedules cannot be changed",
    );
  }
}

async function findOwnedWorkflow(req) {
  validateObjectId(req.params.id, "WORKFLOW_NOT_FOUND", "Workflow not found");
  const workflow = await Workflow.findOne({
    _id: req.params.id,
    ownerId: req.user._id,
  });
  if (!workflow) {
    throw workflowNotFound();
  }
  return workflow;
}

function scheduleError(error) {
  throw httpError(
    400,
    "INVALID_SCHEDULE",
    error instanceof Error ? error.message : "Schedule configuration is invalid",
  );
}

function scheduleData(body, workflow, now = new Date()) {
  const data = {
    workflowId: workflow._id,
    ownerId: workflow.ownerId,
    name: body.name,
    active: body.active,
    type: body.type,
    timezone: body.timezone,
    oneTimeAt: body.oneTimeAt ? new Date(body.oneTimeAt) : undefined,
    intervalMinutes: body.intervalMinutes,
    startAt: body.startAt ? new Date(body.startAt) : undefined,
    time: body.time,
    weekdays: body.weekdays,
    dayOfMonth: body.dayOfMonth,
  };
  return data;
}

export async function createSchedule(req, res) {
  const workflow = await findOwnedWorkflow(req);
  try {
    const graph = validateWorkflowGraph(workflow);
    if (graph.triggerType !== "schedule") {
      throw httpError(
        400,
        "INVALID_SCHEDULE_TRIGGER",
        "Workflow must contain a Schedule trigger",
      );
    }
  } catch (error) {
    throw httpError(
      400,
      error.code || "INVALID_WORKFLOW_GRAPH",
      "Workflow graph must contain one valid Schedule trigger",
    );
  }
  const data = scheduleData(req.validatedBody, workflow);
  let nextRunAt;
  try {
    nextRunAt = calculateNextRun(data);
  } catch (error) {
    scheduleError(error);
  }

  const schedule = await Schedule.create({
    ...data,
    status: data.active ? "active" : "paused",
    nextRunAt,
  });
  return res.status(201).json({ data: schedule });
}

export async function listSchedules(req, res) {
  const workflow = await findOwnedWorkflow(req);
  const filter = {
    workflowId: workflow._id,
    ownerId: req.user._id,
  };
  if (req.query.page === undefined && req.query.limit === undefined) {
    const schedules = await Schedule.find(filter).sort({ createdAt: -1 });
    return res.status(200).json({ data: schedules });
  }

  const page = Number.parseInt(req.query.page || "1", 10);
  const limit = Number.parseInt(req.query.limit || "3", 10);
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw httpError(
      400,
      "INVALID_PAGINATION",
      "Pagination requires page >= 1 and limit between 1 and 100",
    );
  }

  const [schedules, total] = await Promise.all([
    Schedule.aggregate([
      { $match: filter },
      {
        $addFields: {
          schedulePriority: {
            $cond: [
              {
                $in: [
                  {
                    $ifNull: [
                      "$status",
                      {
                        $cond: [{ $eq: ["$active", true] }, "active", "unknown"],
                      },
                    ],
                  },
                  ["active", "paused"],
                ],
              },
              0,
              1,
            ],
          },
        },
      },
      { $sort: { schedulePriority: 1, createdAt: -1, _id: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      { $project: { schedulePriority: 0 } },
    ]),
    Schedule.countDocuments(filter),
  ]);
  return res.status(200).json({
    data: {
      schedules,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page * limit < total,
      },
    },
  });
}

export async function getSchedule(req, res) {
  await findOwnedWorkflow(req);
  validateObjectId(
    req.params.scheduleId,
    "SCHEDULE_NOT_FOUND",
    "Schedule not found",
  );
  const schedule = await Schedule.findOne({
    _id: req.params.scheduleId,
    workflowId: req.params.id,
    ownerId: req.user._id,
  });
  if (!schedule) {
    throw scheduleNotFound();
  }
  return res.status(200).json({ data: schedule });
}

export async function updateSchedule(req, res) {
  await findOwnedWorkflow(req);
  validateObjectId(
    req.params.scheduleId,
    "SCHEDULE_NOT_FOUND",
    "Schedule not found",
  );

  const schedule = await Schedule.findOne({
    _id: req.params.scheduleId,
    workflowId: req.params.id,
    ownerId: req.user._id,
  });
  if (!schedule) {
    throw scheduleNotFound();
  }
  assertMutableSchedule(schedule);

  const scheduleVersionBeforeEdit = schedule.version || 1;
  const scheduleCoordinationEpochBeforeEdit = schedule.coordinationEpoch ?? 0;
  const scheduleClaimBeforeEdit = schedule.claimToken || null;
  const scheduleClaimedByBeforeEdit = schedule.claimedBy || null;
  const runningOccurrenceBeforeEdit = schedule.runningOccurrenceId || null;
  const dispatchReservationBeforeEdit = schedule.dispatchReservation || null;
  const generalUpdates = { ...req.validatedBody };
  delete generalUpdates.active;

  const recurrenceChanged = [
    "type",
    "timezone",
    "oneTimeAt",
    "intervalMinutes",
    "startAt",
    "time",
    "weekdays",
    "dayOfMonth",
  ].some((field) => Object.hasOwn(generalUpdates, field));

  const coordinationFilter = {
    _id: schedule._id,
    workflowId: schedule.workflowId,
    ownerId: schedule.ownerId,
    status: { $in: ["active", "paused"] },
    version: scheduleVersionBeforeEdit,
    coordinationEpoch: scheduleCoordinationEpochBeforeEdit,
    coordinationState: "idle",
  };
  if (scheduleClaimBeforeEdit) {
    coordinationFilter.claimToken = scheduleClaimBeforeEdit;
    coordinationFilter.claimedBy = scheduleClaimedByBeforeEdit;
  } else {
    coordinationFilter.$and = [
      {
        $or: [
          { claimToken: null },
          { claimToken: { $exists: false } },
        ],
      },
    ];
  }
  if (runningOccurrenceBeforeEdit) {
    coordinationFilter.runningOccurrenceId = runningOccurrenceBeforeEdit;
  } else {
    coordinationFilter.$and = coordinationFilter.$and || [];
    coordinationFilter.$and.push(
      {
        $or: [
          { runningOccurrenceId: null },
          { runningOccurrenceId: { $exists: false } },
        ],
      },
    );
  }
  if (dispatchReservationBeforeEdit) {
    coordinationFilter.dispatchReservation = dispatchReservationBeforeEdit;
  } else {
    coordinationFilter.$and = coordinationFilter.$and || [];
    coordinationFilter.$and.push({
      $or: [
        { dispatchReservation: null },
        { dispatchReservation: { $exists: false } },
      ],
    });
  }

  if (!recurrenceChanged) {
    const updated = await Schedule.findOneAndUpdate(
      coordinationFilter,
      { $set: { name: generalUpdates.name } },
      { returnDocument: "after", runValidators: true },
    );
    if (!updated) {
      throw httpError(
        409,
        "SCHEDULE_VERSION_CONFLICT",
        "Schedule changed before this update",
      );
    }
    return res.status(200).json({ data: updated });
  }

  const candidate = {
    ...schedule.toObject(),
    ...generalUpdates,
  };
  if (Object.hasOwn(generalUpdates, "oneTimeAt")) {
    const date = new Date(generalUpdates.oneTimeAt);
    if (Number.isNaN(date.getTime())) {
      scheduleError(new Error("One-time schedule requires a valid date"));
    }
    candidate.oneTimeAt = date;
  }
  if (Object.hasOwn(generalUpdates, "startAt")) {
    const date = new Date(generalUpdates.startAt);
    if (Number.isNaN(date.getTime())) {
      scheduleError(new Error("Interval start time must be valid"));
    }
    candidate.startAt = date;
  }
  let nextRunAt;
  try {
    nextRunAt = calculateNextRun(candidate);
  } catch (error) {
    scheduleError(error);
  }

  let occurrence = runningOccurrenceBeforeEdit
    ? await ScheduledOccurrence.findById(runningOccurrenceBeforeEdit)
    : null;
  if (!occurrence && scheduleClaimBeforeEdit) {
    occurrence = await ScheduledOccurrence.findOne({
      scheduleId: schedule._id,
      claimToken: scheduleClaimBeforeEdit,
      scheduleVersion: scheduleVersionBeforeEdit,
      coordinationEpoch: scheduleCoordinationEpochBeforeEdit,
    }).sort({ createdAt: -1 });
  }
  const execution = occurrence?.executionId
    ? await Execution.findById(occurrence.executionId)
    : occurrence?._id
      ? await Execution.findOne({ occurrenceId: occurrence._id })
      : null;
  const lock = scheduleClaimBeforeEdit
    ? await WorkflowExecutionLock.findOne({
        workflowId: schedule.workflowId,
        ownerToken: scheduleClaimBeforeEdit,
      })
    : null;

  const fenceId = randomBytes(16).toString("hex");
  const pendingFence = {
    fenceId,
    status: "pending",
    scheduleVersion: scheduleVersionBeforeEdit,
    coordinationEpoch: scheduleCoordinationEpochBeforeEdit,
    claimToken: scheduleClaimBeforeEdit,
    claimedBy: scheduleClaimedByBeforeEdit,
    occurrenceId: occurrence?._id || null,
    executionId: execution?._id || null,
    lockGeneration: lock?.generation ?? null,
    dispatchReservation: schedule.dispatchReservation || null,
    reasonCode: "SCHEDULE_RECURRENCE_EDIT",
  };

  const recurrenceSet = {};
  for (const [key, value] of Object.entries(generalUpdates)) {
    if (key !== "oneTimeAt" && key !== "startAt") {
      recurrenceSet[key] = value;
    }
  }
  if (Object.hasOwn(generalUpdates, "oneTimeAt")) {
    recurrenceSet.oneTimeAt = new Date(generalUpdates.oneTimeAt);
  }
  if (Object.hasOwn(generalUpdates, "startAt")) {
    recurrenceSet.startAt = new Date(generalUpdates.startAt);
  }
  recurrenceSet.nextRunAt = nextRunAt;
  recurrenceSet.version = scheduleVersionBeforeEdit + 1;
  recurrenceSet.coordinationEpoch =
    scheduleCoordinationEpochBeforeEdit + 1;
  recurrenceSet.coordinationState = "fencing";
  recurrenceSet.claimedBy = null;
  recurrenceSet.claimToken = null;
  recurrenceSet.claimedAt = null;
  recurrenceSet.leaseExpiresAt = null;
  recurrenceSet.runningOccurrenceId = null;
  recurrenceSet.dispatchReservation = null;
  recurrenceSet.pendingFence = pendingFence;

  const updated = await Schedule.findOneAndUpdate(
    coordinationFilter,
    { $set: recurrenceSet },
    { returnDocument: "after", runValidators: true },
  );
  if (!updated) {
    throw httpError(
      409,
      "SCHEDULE_VERSION_CONFLICT",
      "Schedule claim or recurrence changed before this update",
    );
  }

  const reconciled = await reconcilePendingFences(updated._id);
  return res.status(200).json({ data: reconciled || updated });
}

export async function cancelSchedule(req, res) {
  await findOwnedWorkflow(req);
  validateObjectId(
    req.params.scheduleId,
    "SCHEDULE_NOT_FOUND",
    "Schedule not found",
  );
  const current = await Schedule.findOne({
    _id: req.params.scheduleId,
    workflowId: req.params.id,
    ownerId: req.user._id,
  });
  if (!current) {
    throw scheduleNotFound();
  }
  if (current.status === "cancelled") {
    return res.status(204).end();
  }
  assertMutableSchedule(current);
  if (!["active", "paused"].includes(current.status)) {
    throw httpError(
      409,
      "SCHEDULE_IMMUTABLE",
      "This schedule cannot be cancelled",
    );
  }
  const schedule = await Schedule.findOneAndUpdate(
    {
      _id: current._id,
      workflowId: req.params.id,
      ownerId: req.user._id,
      status: current.status,
    },
    {
      $set: {
        status: "cancelled",
        active: false,
        pauseReason: null,
      },
    },
    { returnDocument: "after" },
  );
  if (!schedule) {
    throw httpError(
      409,
      "SCHEDULE_STATE_CONFLICT",
      "Schedule state changed before it could be cancelled",
    );
  }
  return res.status(204).end();
}

export async function deleteSchedule(req, res) {
  await findOwnedWorkflow(req);
  validateObjectId(
    req.params.scheduleId,
    "SCHEDULE_NOT_FOUND",
    "Schedule not found",
  );
  const filter = {
    _id: req.params.scheduleId,
    workflowId: req.params.id,
    ownerId: req.user._id,
  };
  const current = await Schedule.findOne(filter);
  if (!current) {
    throw scheduleNotFound();
  }
  if (!["completed", "cancelled"].includes(current.status)) {
    throw httpError(
      409,
      "SCHEDULE_IMMUTABLE",
      "Cancel the schedule before deleting it",
    );
  }
  const unresolvedOccurrence = await ScheduledOccurrence.exists({
    scheduleId: current._id,
    status: { $in: ["pending", "claimed", "running", "uncertain"] },
  });
  if (
    unresolvedOccurrence ||
    current.claimToken ||
    current.runningOccurrenceId ||
    current.dispatchReservation ||
    (current.coordinationState && current.coordinationState !== "idle")
  ) {
    throw httpError(
      409,
      "SCHEDULE_IN_USE",
      "This schedule still has an unresolved execution",
    );
  }

  const deleted = await Schedule.findOneAndDelete({
    ...filter,
    status: { $in: ["completed", "cancelled"] },
    coordinationState: { $in: ["idle", null] },
    claimToken: null,
    runningOccurrenceId: null,
    dispatchReservation: null,
  });
  if (!deleted) {
    throw httpError(
      409,
      "SCHEDULE_STATE_CONFLICT",
      "Schedule state changed before it could be deleted",
    );
  }
  return res.status(204).end();
}

export async function setScheduleActivation(req, res) {
  const schedule = await changeScheduleLifecycle(
    req,
    req.validatedBody.active ? "active" : "paused",
  );
  return res.status(200).json({ data: schedule });
}

async function changeScheduleLifecycle(req, status) {
  await findOwnedWorkflow(req);
  validateObjectId(
    req.params.scheduleId,
    "SCHEDULE_NOT_FOUND",
    "Schedule not found",
  );
  const schedule = await Schedule.findOne({
    _id: req.params.scheduleId,
    workflowId: req.params.id,
    ownerId: req.user._id,
  });
  if (!schedule) {
    throw scheduleNotFound();
  }
  assertMutableSchedule(schedule);
  if (schedule.status === status) {
    return schedule;
  }
  if (!["active", "paused"].includes(schedule.status)) {
    throw httpError(
      409,
      "SCHEDULE_IMMUTABLE",
      "This schedule cannot change lifecycle state",
    );
  }
  let nextRunAt;
  if (status === "active") {
    try {
      nextRunAt = calculateNextRun(schedule, new Date());
    } catch (error) {
      scheduleError(error);
    }
  }
  const updated = await Schedule.findOneAndUpdate(
    {
      _id: schedule._id,
      workflowId: schedule.workflowId,
      ownerId: schedule.ownerId,
      status: schedule.status,
    },
    {
      $set: {
        status,
        active: status === "active",
        pauseReason: status === "paused" ? "Paused by operator" : null,
        ...(status === "active" ? { nextRunAt } : {}),
      },
    },
    { returnDocument: "after", runValidators: true },
  );
  if (!updated) {
    throw httpError(
      409,
      "SCHEDULE_STATE_CONFLICT",
      "Schedule state changed before this operation completed",
    );
  }
  return updated;
}

export async function pauseSchedule(req, res) {
  const schedule = await changeScheduleLifecycle(req, "paused");
  return res.status(200).json({ data: schedule });
}

export async function resumeSchedule(req, res) {
  const schedule = await changeScheduleLifecycle(req, "active");
  return res.status(200).json({ data: schedule });
}

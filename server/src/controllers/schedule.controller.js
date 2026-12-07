import Schedule from "../models/schedule.model.js";
import Workflow from "../models/workflow.model.js";
import { httpError } from "../utils/http-error.js";
import { calculateNextRun } from "../services/schedule-recurrence.service.js";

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
  const data = scheduleData(req.validatedBody, workflow);
  let nextRunAt;
  try {
    nextRunAt = calculateNextRun(data);
  } catch (error) {
    scheduleError(error);
  }

  const schedule = await Schedule.create({
    ...data,
    nextRunAt,
  });
  return res.status(201).json({ data: schedule });
}

export async function listSchedules(req, res) {
  const workflow = await findOwnedWorkflow(req);
  const schedules = await Schedule.find({
    workflowId: workflow._id,
    ownerId: req.user._id,
  }).sort({ createdAt: -1 });
  return res.status(200).json({ data: schedules });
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

  if (recurrenceChanged) {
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
    try {
      schedule.nextRunAt = calculateNextRun(candidate);
    } catch (error) {
      scheduleError(error);
    }
  }

  for (const [key, value] of Object.entries(generalUpdates)) {
    if (key !== "oneTimeAt" && key !== "startAt") {
      schedule.set(key, value);
    }
  }
  if (Object.hasOwn(generalUpdates, "oneTimeAt")) {
    schedule.oneTimeAt = new Date(generalUpdates.oneTimeAt);
  }
  if (Object.hasOwn(generalUpdates, "startAt")) {
    schedule.startAt = new Date(generalUpdates.startAt);
  }

  await schedule.save();
  return res.status(200).json({ data: schedule });
}

export async function deleteSchedule(req, res) {
  await findOwnedWorkflow(req);
  validateObjectId(
    req.params.scheduleId,
    "SCHEDULE_NOT_FOUND",
    "Schedule not found",
  );
  const schedule = await Schedule.findOneAndDelete({
    _id: req.params.scheduleId,
    workflowId: req.params.id,
    ownerId: req.user._id,
  });
  if (!schedule) {
    throw scheduleNotFound();
  }
  return res.status(204).end();
}

export async function setScheduleActivation(req, res) {
  await findOwnedWorkflow(req);
  validateObjectId(
    req.params.scheduleId,
    "SCHEDULE_NOT_FOUND",
    "Schedule not found",
  );
  const schedule = await Schedule.findOneAndUpdate(
    {
      _id: req.params.scheduleId,
      workflowId: req.params.id,
      ownerId: req.user._id,
    },
    { $set: { active: req.validatedBody.active } },
    { returnDocument: "after", runValidators: true },
  );
  if (!schedule) {
    throw scheduleNotFound();
  }
  return res.status(200).json({ data: schedule });
}

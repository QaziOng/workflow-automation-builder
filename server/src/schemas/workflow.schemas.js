import { z } from "zod";

const workflowDetailsSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000),
  })
  .strict();

export const createWorkflowSchema = workflowDetailsSchema.extend({
  name: workflowDetailsSchema.shape.name.default("Untitled workflow"),
  description: workflowDetailsSchema.shape.description.default(""),
  companyId: z.string().regex(/^[\da-f]{24}$/i).optional(),
  teamId: z.string().regex(/^[\da-f]{24}$/i).optional(),
  assignedUserIds: z
    .array(z.string().regex(/^[\da-f]{24}$/i))
    .max(100)
    .optional(),
}).refine(
  ({ companyId, teamId, assignedUserIds }) =>
    Boolean(companyId) || (!teamId && !assignedUserIds?.length),
  { message: "Team and assignees require company ownership", path: ["companyId"] },
);
const workflowNodeSchema = z.record(z.string(), z.unknown());
const workflowEdgeSchema = z.record(z.string(), z.unknown());

export const updateWorkflowSchema = workflowDetailsSchema
  .partial()
  .extend({
    nodes: z.array(workflowNodeSchema).optional(),
    edges: z.array(workflowEdgeSchema).optional(),
    teamId: z.string().regex(/^[\da-f]{24}$/i).nullable().optional(),
    assignedUserIds: z
      .array(z.string().regex(/^[\da-f]{24}$/i))
      .max(100)
      .optional(),
  })
  .refine((details) => Object.keys(details).length > 0, {
    message: "At least one workflow detail must be provided",
  });

export const manualExecutionSchema = z.record(z.string(), z.unknown());

export const workflowActivationSchema = z
  .object({
    active: z.boolean(),
  })
  .strict();

export const emptyWorkflowRequestSchema = z.object({}).strict();

const ianaTimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .refine((timezone) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
      return true;
    } catch {
      return false;
    }
  }, "Timezone must be a valid IANA timezone");

const scheduleTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must use 24-hour HH:mm format");

export const createScheduleSchema = z
  .object({
    name: z.string().trim().min(1).max(120).default("Schedule"),
    active: z.boolean().default(false),
    type: z.enum(["oneTime", "interval", "daily", "weekly", "monthly"]),
    timezone: ianaTimezoneSchema.default("UTC"),
    oneTimeAt: z.string().optional(),
    intervalMinutes: z.number().int().min(15).optional(),
    startAt: z.string().optional(),
    time: scheduleTimeSchema.optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).optional(),
    dayOfMonth: z.number().int().min(1).max(31).optional(),
  })
  .strict();

export const updateScheduleSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    type: z.enum(["oneTime", "interval", "daily", "weekly", "monthly"]).optional(),
    timezone: ianaTimezoneSchema.optional(),
    oneTimeAt: z.string().optional(),
    intervalMinutes: z.number().int().min(15).optional(),
    startAt: z.string().optional(),
    time: scheduleTimeSchema.optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).optional(),
    dayOfMonth: z.number().int().min(1).max(31).optional(),
  })
  .strict()
  .refine((details) => Object.keys(details).length > 0, {
    message: "At least one schedule detail must be provided",
  });

export const scheduleActivationSchema = z
  .object({
    active: z.boolean(),
  })
  .strict();

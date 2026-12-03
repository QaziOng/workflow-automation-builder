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
});

const workflowNodeSchema = z.record(z.string(), z.unknown());
const workflowEdgeSchema = z.record(z.string(), z.unknown());

export const updateWorkflowSchema = workflowDetailsSchema
  .partial()
  .extend({
    nodes: z.array(workflowNodeSchema).optional(),
    edges: z.array(workflowEdgeSchema).optional(),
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

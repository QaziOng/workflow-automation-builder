import { z } from "zod";

import { passwordSchema } from "./auth.schemas.js";

const invitationTokenSchema = z.string().regex(/^[\da-f]{64}$/i);

export const companyApplicationSchema = z
  .object({
    companyName: z.string().trim().min(1).max(120),
    contactName: z.string().trim().min(1).max(100),
    email: z.string().trim().toLowerCase().email().max(254),
  })
  .strict();

export const companyApplicationDecisionSchema = z
  .object({
    reason: z.string().trim().max(1000).optional().default(""),
  })
  .strict();

export const companyInvitationAcceptanceSchema = z
  .object({
    token: invitationTokenSchema,
    name: z.string().trim().min(1).max(100).optional(),
    password: passwordSchema.optional(),
  })
  .strict()
  .refine(
    ({ name, password }) => (name === undefined) === (password === undefined),
    { message: "Name and password must be provided together", path: ["name"] },
  );

export const companyTeamSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
  })
  .strict();

export const companyMemberInvitationSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    role: z.enum(["company_admin", "team_lead", "worker"]),
    teamId: z.string().regex(/^[\da-f]{24}$/i).optional(),
  })
  .strict()
  .refine(
    ({ role, teamId }) =>
      (role === "company_admin" && teamId === undefined) ||
      (role !== "company_admin" && teamId !== undefined),
    {
      message: "A team must be selected for Team Leads and Workers only",
      path: ["teamId"],
    },
  );

export const companyMemberUpdateSchema = z
  .object({
    role: z.enum(["company_admin", "team_lead", "worker"]),
    teamId: z.union([z.string().regex(/^[\da-f]{24}$/i), z.null()]),
    reason: z.string().trim().max(1000).optional().default(""),
  })
  .strict()
  .refine(
    ({ role, teamId }) =>
      (role === "company_admin" && teamId === null) ||
      (role !== "company_admin" && typeof teamId === "string"),
    {
      message: "Company Admins cannot be assigned to a team; other roles require one",
      path: ["teamId"],
    },
  );

export const companyMemberRemovalSchema = z
  .object({
    reason: z.string().trim().max(1000).optional().default(""),
  })
  .strict();

export const companyMemberInvitationAcceptanceSchema = z
  .object({
    token: invitationTokenSchema,
    name: z.string().trim().min(1).max(100).optional(),
    password: passwordSchema.optional(),
  })
  .strict()
  .refine(
    ({ name, password }) => (name === undefined) === (password === undefined),
    { message: "Name and password must be provided together", path: ["name"] },
  );

export const companyStatusSchema = z
  .object({
    status: z.enum(["active", "suspended"]),
    reason: z.string().trim().max(1000).optional().default(""),
  })
  .strict();

const adminDirectoryPaginationSchema = {
  search: z.string().trim().max(100).optional().default(""),
  page: z
    .string()
    .regex(/^[1-9]\d{0,4}$/)
    .optional()
    .transform((value) => Number(value || "1"))
    .pipe(z.number().int().min(1).max(10000)),
  limit: z
    .string()
    .regex(/^[1-9]\d{0,2}$/)
    .optional()
    .transform((value) => Number(value || "20"))
    .pipe(z.number().int().min(1).max(100)),
};

export const adminUserQuerySchema = z
  .object({
    ...adminDirectoryPaginationSchema,
    role: z.enum(["user", "super_admin"]).optional(),
    verified: z.enum(["true", "false"]).optional(),
  })
  .strict();

export const adminCompanyQuerySchema = z
  .object({
    ...adminDirectoryPaginationSchema,
    status: z.enum(["active", "suspended"]).optional(),
  })
  .strict();

export const adminCompanyMembersQuerySchema = z
  .object({
    page: adminDirectoryPaginationSchema.page,
    limit: adminDirectoryPaginationSchema.limit,
    role: z.enum(["company_admin", "team_lead", "worker"]).optional(),
  })
  .strict();

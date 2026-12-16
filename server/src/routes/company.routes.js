import { Router } from "express";
import rateLimit from "express-rate-limit";

import {
  acceptCompanyMemberInvitation,
  acceptCompanyInvitation,
  createCompanyTeam,
  getCompanyWorkspace,
  inviteCompanyMember,
  listMyCompanies,
  removeCompanyMember,
  submitCompanyApplication,
  updateCompanyMember,
} from "../controllers/company.controller.js";
import {
  requireCompanyAdmin,
  requireCompanyMembership,
} from "../middleware/company-membership.middleware.js";
import { optionalAuth, requireAuth } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate-body.middleware.js";
import {
  companyApplicationSchema,
  companyInvitationAcceptanceSchema,
  companyMemberInvitationAcceptanceSchema,
  companyMemberInvitationSchema,
  companyMemberRemovalSchema,
  companyMemberUpdateSchema,
  companyTeamSchema,
} from "../schemas/company.schemas.js";

const router = Router();
const enrollmentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === "test" ? 100 : 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler(_req, res) {
    return res.status(429).json({
      error: {
        code: "RATE_LIMITED",
        message: "Too many company enrollment requests. Try again later.",
      },
    });
  },
});

router.post(
  "/applications",
  enrollmentLimiter,
  validateBody(companyApplicationSchema),
  submitCompanyApplication,
);
router.post(
  "/invitations/accept",
  enrollmentLimiter,
  optionalAuth,
  validateBody(companyInvitationAcceptanceSchema),
  acceptCompanyInvitation,
);
router.post(
  "/invitations/members/accept",
  enrollmentLimiter,
  optionalAuth,
  validateBody(companyMemberInvitationAcceptanceSchema),
  acceptCompanyMemberInvitation,
);
router.get("/mine", requireAuth, listMyCompanies);
router.get(
  "/:companyId/workspace",
  requireAuth,
  requireCompanyMembership,
  getCompanyWorkspace,
);
router.post(
  "/:companyId/teams",
  requireAuth,
  requireCompanyMembership,
  requireCompanyAdmin,
  validateBody(companyTeamSchema),
  createCompanyTeam,
);
router.post(
  "/:companyId/invitations",
  requireAuth,
  requireCompanyMembership,
  requireCompanyAdmin,
  validateBody(companyMemberInvitationSchema),
  inviteCompanyMember,
);
router.patch(
  "/:companyId/members/:membershipId",
  requireAuth,
  requireCompanyMembership,
  requireCompanyAdmin,
  validateBody(companyMemberUpdateSchema),
  updateCompanyMember,
);
router.delete(
  "/:companyId/members/:membershipId",
  requireAuth,
  requireCompanyMembership,
  requireCompanyAdmin,
  validateBody(companyMemberRemovalSchema),
  removeCompanyMember,
);

export default router;

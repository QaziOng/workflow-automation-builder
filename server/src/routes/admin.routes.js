import { Router } from "express";

import {
  approveCompanyApplication,
  denyCompanyApplication,
  getAdminCompanyDetails,
  listAdminCompanyMembers,
  listAdminUsers,
  listAuditLog,
  listCompanies,
  listCompanyApplications,
  notifyCompanyApplicationDenied,
  revokeCompanyInvitation,
  setCompanyStatus,
} from "../controllers/company.controller.js";
import { requireAuth, requireSuperAdmin } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate-body.middleware.js";
import { validateQuery } from "../middleware/validate-query.middleware.js";
import {
  adminCompanyMembersQuerySchema,
  adminCompanyQuerySchema,
  adminUserQuerySchema,
  companyApplicationDecisionSchema,
  companyStatusSchema,
} from "../schemas/company.schemas.js";

const router = Router();

router.use(requireAuth, requireSuperAdmin);
router.get("/me", (req, res) =>
  res.status(200).json({
    data: {
      id: req.user.id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
    },
  }),
);
router.get("/company-applications", listCompanyApplications);
router.get("/users", validateQuery(adminUserQuerySchema), listAdminUsers);
router.get(
  "/companies",
  validateQuery(adminCompanyQuerySchema),
  listCompanies,
);
router.get("/companies/:companyId", getAdminCompanyDetails);
router.get(
  "/companies/:companyId/members",
  validateQuery(adminCompanyMembersQuerySchema),
  listAdminCompanyMembers,
);
router.get("/audit-log", listAuditLog);
router.patch(
  "/companies/:companyId/status",
  validateBody(companyStatusSchema),
  setCompanyStatus,
);
router.post(
  "/company-applications/:applicationId/approve",
  approveCompanyApplication,
);
router.post(
  "/company-applications/:applicationId/deny",
  validateBody(companyApplicationDecisionSchema),
  denyCompanyApplication,
);
router.post(
  "/company-applications/:applicationId/notify-denial",
  notifyCompanyApplicationDenied,
);
router.post(
  "/company-applications/:applicationId/revoke-invitation",
  revokeCompanyInvitation,
);

export default router;

import mongoose from "mongoose";

import Company from "../models/company.model.js";
import CompanyMembership from "../models/company-membership.model.js";
import { httpError } from "../utils/http-error.js";

export async function requireCompanyMembership(req, _res, next) {
  if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
    return next(httpError(404, "COMPANY_NOT_FOUND", "Company not found"));
  }

  const company = await Company.findById(req.params.companyId);
  if (!company) {
    return next(httpError(404, "COMPANY_NOT_FOUND", "Company not found"));
  }

  const membership = await CompanyMembership.findOne({
    companyId: company._id,
    userId: req.user._id,
  });
  if (!membership) {
    return next(
      httpError(403, "COMPANY_ACCESS_DENIED", "Company membership is required"),
    );
  }

  req.company = company;
  req.companyMembership = membership;
  return next();
}

export function requireCompanyAdmin(req, _res, next) {
  if (req.companyMembership?.role !== "company_admin") {
    return next(
      httpError(403, "COMPANY_ADMIN_REQUIRED", "Company Admin access is required"),
    );
  }
  return next();
}

import { apiRequest } from "./apiClient.js";

function queryString(options = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && value !== "") {
      query.set(key, String(value));
    }
  }
  const value = query.toString();
  return value ? `?${value}` : "";
}

export function listCompanyApplications() {
  return apiRequest("/admin/company-applications");
}

export function listAdminUsers(options) {
  return apiRequest(`/admin/users${queryString(options)}`);
}

export function listCompanies(options) {
  return apiRequest(`/admin/companies${queryString(options)}`);
}

export function getAdminCompanyDetails(companyId) {
  return apiRequest(`/admin/companies/${encodeURIComponent(companyId)}`);
}

export function listAdminCompanyMembers(companyId, options) {
  return apiRequest(
    `/admin/companies/${encodeURIComponent(companyId)}/members${queryString(options)}`,
  );
}

export function listAuditLog() {
  return apiRequest("/admin/audit-log");
}

export function setCompanyStatus(companyId, status) {
  return apiRequest(
    `/admin/companies/${encodeURIComponent(companyId)}/status`,
    { method: "PATCH", body: { status } },
  );
}

export function approveCompanyApplication(applicationId) {
  return apiRequest(
    `/admin/company-applications/${encodeURIComponent(applicationId)}/approve`,
    { method: "POST" },
  );
}

export function denyCompanyApplication(applicationId, reason = "") {
  return apiRequest(
    `/admin/company-applications/${encodeURIComponent(applicationId)}/deny`,
    { method: "POST", body: { reason } },
  );
}

export function notifyCompanyApplicationDenied(applicationId) {
  return apiRequest(
    `/admin/company-applications/${encodeURIComponent(applicationId)}/notify-denial`,
    { method: "POST" },
  );
}

export function revokeCompanyInvitation(applicationId) {
  return apiRequest(
    `/admin/company-applications/${encodeURIComponent(applicationId)}/revoke-invitation`,
    { method: "POST" },
  );
}

import { apiRequest } from "./apiClient.js";

export function submitCompanyApplication(details) {
  return apiRequest("/company/applications", {
    method: "POST",
    body: details,
  });
}

export function acceptCompanyInvitation(details) {
  return apiRequest("/company/invitations/accept", {
    method: "POST",
    body: details,
  });
}

export function acceptCompanyMemberInvitation(details) {
  return apiRequest("/company/invitations/members/accept", {
    method: "POST",
    body: details,
  });
}

export function listMyCompanies() {
  return apiRequest("/company/mine");
}

export function getCompanyWorkspace(companyId) {
  return apiRequest(`/company/${companyId}/workspace`);
}

export function createCompanyTeam(companyId, details) {
  return apiRequest(`/company/${companyId}/teams`, {
    method: "POST",
    body: details,
  });
}

export function inviteCompanyMember(companyId, details) {
  return apiRequest(`/company/${companyId}/invitations`, {
    method: "POST",
    body: details,
  });
}

export function updateCompanyMember(companyId, membershipId, details) {
  return apiRequest(`/company/${companyId}/members/${membershipId}`, {
    method: "PATCH",
    body: details,
  });
}

export function removeCompanyMember(companyId, membershipId, details) {
  return apiRequest(`/company/${companyId}/members/${membershipId}`, {
    method: "DELETE",
    body: details,
  });
}

export function listCompanyWorkflows(companyId) {
  const query = new URLSearchParams({ companyId });
  return apiRequest(`/workflows?${query.toString()}`);
}

export function createCompanyWorkflow(companyId, details) {
  return apiRequest("/workflows", {
    method: "POST",
    body: { ...details, companyId },
  });
}

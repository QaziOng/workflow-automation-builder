import { apiRequest } from "./apiClient.js";

export function listWorkflows() {
  return apiRequest("/workflows");
}

export function getWorkflow(id) {
  return apiRequest(`/workflows/${encodeURIComponent(id)}`);
}

export function createWorkflow(details) {
  return apiRequest("/workflows", {
    method: "POST",
    body: details,
  });
}

export function updateWorkflow(id, details) {
  return apiRequest(`/workflows/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: details,
  });
}

export function deleteWorkflow(id) {
  return apiRequest(`/workflows/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

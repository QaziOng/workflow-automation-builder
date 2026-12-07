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

export function executeWorkflow(id, input) {
  return apiRequest(`/workflows/${encodeURIComponent(id)}/execute`, {
    method: "POST",
    body: input,
  });
}

export function createOrRotateWebhookCredential(id) {
  return apiRequest(`/workflows/${encodeURIComponent(id)}/webhook`, {
    method: "POST",
  });
}

export function setWorkflowActivation(id, active) {
  return apiRequest(`/workflows/${encodeURIComponent(id)}/activation`, {
    method: "PATCH",
    body: { active },
  });
}

export function revokeWebhookCredential(id) {
  return apiRequest(`/workflows/${encodeURIComponent(id)}/webhook`, {
    method: "DELETE",
  });
}

export function listSchedules(id) {
  return apiRequest(`/workflows/${encodeURIComponent(id)}/schedules`);
}

export function createSchedule(id, details) {
  return apiRequest(`/workflows/${encodeURIComponent(id)}/schedules`, {
    method: "POST",
    body: details,
  });
}

export function updateSchedule(id, scheduleId, details) {
  return apiRequest(
    `/workflows/${encodeURIComponent(id)}/schedules/${encodeURIComponent(scheduleId)}`,
    { method: "PATCH", body: details },
  );
}

export function setScheduleActivation(id, scheduleId, active) {
  return apiRequest(
    `/workflows/${encodeURIComponent(id)}/schedules/${encodeURIComponent(scheduleId)}${active ? "/resume" : "/pause"}`,
    { method: "POST" },
  );
}

export function deleteSchedule(id, scheduleId) {
  return apiRequest(
    `/workflows/${encodeURIComponent(id)}/schedules/${encodeURIComponent(scheduleId)}`,
    { method: "DELETE" },
  );
}

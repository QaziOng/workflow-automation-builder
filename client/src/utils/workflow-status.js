import { getScheduleStatus } from "./schedule-display.js";

export function getWorkflowTriggerStatus(workflow, schedules) {
  const triggerType = workflow.nodes?.find((node) => node.type === "trigger")
    ?.data?.config?.triggerType;

  if (triggerType === "webhook") {
    const active = Boolean(workflow.active);
    return { label: `Webhook ${active ? "active" : "inactive"}`, active };
  }

  if (triggerType === "schedule") {
    if (!Array.isArray(schedules)) {
      return { label: "Schedule", active: null };
    }

    const active = schedules.some(
      (schedule) => getScheduleStatus(schedule) === "active",
    );
    return { label: `Schedule ${active ? "active" : "inactive"}`, active };
  }

  return { label: "Manual", active: null };
}

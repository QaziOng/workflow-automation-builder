import * as workflowService from "../services/workflowService.js";

export async function commitScheduleDrafts(workflowId, changes, onSaved) {
  for (const change of changes) {
    let savedSchedule;
    if (change.operation === "create") {
      savedSchedule = await workflowService.createSchedule(
        workflowId,
        change.details,
      );
    } else if (change.operation === "update") {
      savedSchedule = await workflowService.updateSchedule(
        workflowId,
        change.key,
        change.details,
      );
    } else if (change.operation === "delete") {
      await workflowService.deleteSchedule(workflowId, change.key);
    } else {
      throw new Error(`Unsupported schedule change: ${change.operation}`);
    }

    onSaved(change, savedSchedule);
  }
}

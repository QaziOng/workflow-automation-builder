import AuditLog from "../models/audit-log.model.js";

export function recordAuditEvent({
  actorUserId,
  companyId = null,
  action,
  targetType,
  targetId,
  reason = "",
  result = "success",
  details = {},
}) {
  return AuditLog.create({
    actorUserId,
    companyId,
    action,
    targetType,
    targetId,
    reason,
    result,
    details,
  });
}

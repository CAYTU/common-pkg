/**
 * The platform audit log: who changed what, when, and what it was before.
 *
 *   AuditService.log(req, userId, AuditAction.Login)          // expires
 *   await AuditService.record({ action, targetType, ... })    // permanent
 */

export * from "./models/audit-log";
export * from "./audit.service";
export * from "./migrations/audit-log-per-doc-ttl";

/**
 * Writing and reading audit records.
 *
 * Two write methods, because the two kinds of record want opposite failure
 * behaviour. A swallowed login-event write costs a line of noise. A swallowed
 * settings write means the FX rate changed and nothing recorded it, and nobody
 * finds out until someone asks who changed it.
 *
 *   log()    : authentication events. Fire and forget, expires.
 *   record() : configuration changes. Awaited, throws, permanent.
 */

import { Request } from "express";
import { FilterQuery } from "mongoose";
import AuditLog, {
  AuditAction,
  AuditLogDoc,
  AuditLogInterface,
  AuditTargetType,
} from "./models/audit-log";
import { getSetting } from "../settings/store";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string") return forwarded.split(",")[0].trim();
  return req.ip || "unknown";
}

export interface RecordAuditInput {
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  before?: unknown;
  after?: unknown;
  /** Absent for a migration or automated change, which is allowed. */
  userId?: string;
  req?: Request;
  metadata?: Record<string, any>;
}

export interface ListAuditInput {
  userId?: string;
  action?: AuditAction;
  targetType?: AuditTargetType;
  targetId?: string;
  from?: Date;
  to?: Date;
  limit?: number;
  offset?: number;
}

export class AuditService {
  /**
   * Record an authentication event. Never throws, never awaited.
   * Expires after the configured retention window.
   */
  static log(
    req: Request,
    userId: string,
    action: AuditAction,
    metadata?: Record<string, any>,
  ): void {
    const retentionDays = getSetting("platform.auditLogRetentionDays");

    AuditLog.build({
      userId,
      action,
      ip: getClientIp(req),
      userAgent: req.headers["user-agent"],
      metadata,
      expiresAt: new Date(Date.now() + retentionDays * MS_PER_DAY),
    })
      .save()
      .catch(() => {});
  }

  /**
   * Record a configuration change. Awaited and allowed to throw, so a caller
   * that cannot record the change can refuse to make it.
   *
   * Never sets `expiresAt`, so these are kept indefinitely.
   */
  static async record(input: RecordAuditInput): Promise<AuditLogDoc> {
    const attrs: AuditLogInterface = {
      userId: input.userId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      before: input.before,
      after: input.after,
      metadata: input.metadata,
    };

    if (input.req) {
      attrs.ip = getClientIp(input.req);
      attrs.userAgent = input.req.headers["user-agent"];
    }

    return AuditLog.build(attrs).save();
  }

  /** Audit records for one user, most recent first. */
  static async getByUser(
    userId: string,
    { limit = 50, offset = 0 }: { limit?: number; offset?: number } = {},
  ) {
    return AuditLog.find({ userId })
      .sort({ createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .lean()
      .exec();
  }

  /**
   * Query by any combination of person, action, target and time window.
   *
   * This is what makes a settings history possible: the previous read path
   * required a `:userId` in the route and hardcoded `filter = { userId }`, so
   * "what happened to this setting, by anyone" was unanswerable.
   */
  static async list(input: ListAuditInput = {}) {
    const { limit = 50, offset = 0 } = input;
    const filter: FilterQuery<AuditLogDoc> = {};

    if (input.userId) filter.userId = input.userId;
    if (input.action) filter.action = input.action;
    if (input.targetType) filter.targetType = input.targetType;
    if (input.targetId) filter.targetId = input.targetId;
    if (input.from || input.to) {
      filter.createdAt = {};
      if (input.from) filter.createdAt.$gte = input.from;
      if (input.to) filter.createdAt.$lte = input.to;
    }

    const [items, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip(offset)
        .limit(Math.min(limit, 200))
        .lean()
        .exec(),
      AuditLog.countDocuments(filter).exec(),
    ]);

    return { items, total, limit, offset };
  }
}

export { AuditAction, AuditTargetType };

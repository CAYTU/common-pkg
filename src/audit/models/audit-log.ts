/**
 * The platform audit log.
 *
 * One collection, two retention policies. Login noise expires; settings changes
 * do not. That works because the TTL index sits on a per-document `expiresAt`
 * field rather than on `createdAt`. MongoDB only expires a document where the
 * indexed field is present and holds a date, so an authentication event sets it
 * and a settings event omits it and persists.
 *
 * A `createdAt` TTL could not express that, and "who changed the credit-to-CFA
 * rate, when, and what was it before" is exactly the question asked eight months
 * later.
 *
 * This lives in the shared package rather than in auth because it is the
 * platform's audit log, not auth's. Every service shares the `global` database;
 * two definitions of one collection drift, and the `action` enum validator means
 * one service's writes eventually start being rejected by the other's schema.
 */

import mongoose, { Document, Model } from "mongoose";

export enum AuditAction {
  // Authentication, expiring
  Login = "login",
  LoginFailed = "login_failed",
  Logout = "logout",
  PasswordChange = "password_change",
  PasswordReset = "password_reset",
  TokenRefresh = "token_refresh",
  ApiTokenCreate = "api_token_create",
  ApiTokenRevoke = "api_token_revoke",
  OAuthLogin = "oauth_login",
  ProviderLink = "provider_link",
  ProviderUnlink = "provider_unlink",
  TwoFactorEnabled = "two_factor_enabled",
  TwoFactorDisabled = "two_factor_disabled",
  TwoFactorRecoveryUsed = "two_factor_recovery_used",
  SessionRevoke = "session_revoke",
  AccountLocked = "account_locked",

  // Configuration, permanent
  PlatformSettingUpdated = "platform_setting_updated",
  PlatformSettingReset = "platform_setting_reset",
  OrganizationSettingsUpdated = "organization_settings_updated",
}

/** What a record is about, so history can be queried by thing as well as by person. */
export enum AuditTargetType {
  PlatformSetting = "platform_setting",
  Organization = "organization",
  User = "user",
}

export interface AuditLogInterface {
  /**
   * Who did it. Optional: a migration or an automated job has no user, and
   * requiring one there would mean either inventing a fake id or not recording
   * the change at all.
   */
  userId?: string;
  action: AuditAction;
  ip?: string;
  userAgent?: string;
  /** The thing changed. Together with targetId this is the history query. */
  targetType?: AuditTargetType;
  targetId?: string;
  /** Explicit fields, not buried in `metadata`, so every writer agrees on the
   *  shape and a history view can render one. */
  before?: unknown;
  after?: unknown;
  /** Genuine extras only. Never before/after. */
  metadata?: Record<string, any>;
  /** When this record self-deletes. Absent means keep forever. */
  expiresAt?: Date;
}

export interface AuditLogDoc extends Document, AuditLogInterface {
  createdAt: Date;
  updatedAt: Date;
}

interface AuditLogModel extends Model<AuditLogDoc> {
  build: (attrs: AuditLogInterface) => AuditLogDoc;
}

const auditLogSchema = new mongoose.Schema<AuditLogDoc>(
  {
    userId: { type: String, index: true },
    action: {
      type: String,
      required: true,
      enum: Object.values(AuditAction),
      index: true,
    },
    ip: { type: String },
    userAgent: { type: String },
    targetType: { type: String, enum: Object.values(AuditTargetType) },
    targetId: { type: String },
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },
    metadata: { type: mongoose.Schema.Types.Mixed },
    expiresAt: { type: Date },
  },
  {
    collection: "auditlogs",
    timestamps: true,
    toJSON: {
      transform(_, ret: Record<string, unknown>) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
      },
    },
  },
);

// Expire only documents that carry an expiry. `expireAfterSeconds: 0` means
// "delete when the date passes", and a document without the field is skipped.
auditLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// "What happened to this setting, by anyone": the query the old read path
// could not express.
auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });

auditLogSchema.statics.build = (attrs: AuditLogInterface) =>
  new AuditLog(attrs);

export const AuditLog: AuditLogModel =
  (mongoose.models.AuditLog as AuditLogModel) ??
  mongoose.model<AuditLogDoc, AuditLogModel>("AuditLog", auditLogSchema);

export default AuditLog;

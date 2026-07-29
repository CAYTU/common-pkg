/**
 * Identity and session policy.
 *
 * The whole point of these being settings is not needing a deploy during an
 * incident: shorten a token TTL, tighten a rate limit, mandate MFA, or close
 * signup while an abuse wave is in progress.
 */

import {
  SettingCategory,
  booleanSetting,
  enumSetting,
  numberSetting,
  stringListSetting,
} from "../types";
import { UserRole } from "../../types/utils";

const SIGNUP_ROLES = [
  UserRole.Customer,
  UserRole.Operator,
  UserRole.Invited,
] as const;

export const AUTH_SETTINGS = {
  "auth.accessTokenTtlMinutes": numberSetting({
    key: "auth.accessTokenTtlMinutes",
    category: SettingCategory.Auth,
    label: "Access token lifetime",
    description:
      "How long an issued access token stays valid. The access cookie is set to the same window, so the two can no longer drift.",
    unit: "minutes",
    default: 15,
    min: 1,
    max: 24 * 60,
    integer: true,
  }),

  "auth.sessionLifetimeDays": numberSetting({
    key: "auth.sessionLifetimeDays",
    category: SettingCategory.Auth,
    label: "Session lifetime",
    description:
      "How long a refresh token, and the session it belongs to, stays valid. Lowering it does not revoke sessions already issued.",
    unit: "days",
    default: 7,
    min: 1,
    max: 365,
    integer: true,
  }),

  "auth.lockoutMaxAttempts": numberSetting({
    key: "auth.lockoutMaxAttempts",
    category: SettingCategory.Auth,
    label: "Failed logins before lockout",
    description:
      "Consecutive failed password attempts that lock an account. A successful login resets the counter.",
    unit: "attempts",
    default: 5,
    min: 1,
    max: 100,
    integer: true,
  }),

  "auth.lockoutDurationMinutes": numberSetting({
    key: "auth.lockoutDurationMinutes",
    category: SettingCategory.Auth,
    label: "Lockout duration",
    description:
      "How long a locked account stays locked. The number quoted in the lockout error message is read from here.",
    unit: "minutes",
    default: 15,
    min: 1,
    max: 24 * 60,
    integer: true,
  }),

  "auth.twoFactorChallengeMinutes": numberSetting({
    key: "auth.twoFactorChallengeMinutes",
    category: SettingCategory.Auth,
    label: "Two-factor challenge window",
    description:
      "How long a user has to enter their second factor after a correct password before the challenge expires.",
    unit: "minutes",
    default: 5,
    min: 1,
    max: 60,
    integer: true,
  }),

  "auth.mfaRequired": booleanSetting({
    key: "auth.mfaRequired",
    category: SettingCategory.Auth,
    label: "Require two-factor for everyone",
    description:
      "Mandate a second factor platform-wide. Users without one are forced to enrol at their next login instead of being let straight in.",
    default: false,
  }),

  "auth.mfaRequiredRoles": stringListSetting({
    key: "auth.mfaRequiredRoles",
    category: SettingCategory.Auth,
    label: "Require two-factor for these roles",
    description:
      "Mandate a second factor only for the roles listed here. Ignored when two-factor is already required for everyone.",
    default: [],
    maxItems: 20,
  }),

  "auth.passwordMinLength": numberSetting({
    key: "auth.passwordMinLength",
    clientVisible: true,
    category: SettingCategory.Auth,
    label: "Minimum password length",
    description:
      "Enforced on register, password reset and password change. Raising it does not invalidate existing passwords.",
    default: 6,
    min: 6,
    max: 64,
    integer: true,
  }),

  "auth.passwordMaxLength": numberSetting({
    key: "auth.passwordMaxLength",
    clientVisible: true,
    category: SettingCategory.Auth,
    label: "Maximum password length",
    description:
      "Upper bound accepted by the password validators. Must be at least the minimum length.",
    default: 20,
    min: 8,
    max: 512,
    integer: true,
  }),

  "auth.rateLimitWindowMinutes": numberSetting({
    key: "auth.rateLimitWindowMinutes",
    category: SettingCategory.Auth,
    label: "Rate limit window",
    description:
      "The window both auth rate limits count requests over, per client IP.",
    unit: "minutes",
    default: 15,
    min: 1,
    max: 24 * 60,
    integer: true,
  }),

  "auth.rateLimitSensitiveMax": numberSetting({
    key: "auth.rateLimitSensitiveMax",
    category: SettingCategory.Auth,
    label: "Rate limit, sensitive endpoints",
    description:
      "Requests allowed per window per IP on login, register and password reset.",
    unit: "requests",
    default: 10,
    min: 1,
    max: 10_000,
    integer: true,
  }),

  "auth.rateLimitGeneralMax": numberSetting({
    key: "auth.rateLimitGeneralMax",
    category: SettingCategory.Auth,
    label: "Rate limit, general endpoints",
    description:
      "Requests allowed per window per IP on the remaining auth endpoints.",
    unit: "requests",
    default: 60,
    min: 1,
    max: 10_000,
    integer: true,
  }),

  "registration.selfSignupEnabled": booleanSetting({
    key: "registration.selfSignupEnabled",
    clientVisible: true,
    category: SettingCategory.Registration,
    label: "Allow self-service signup",
    description:
      "Turn off to close public registration during an abuse incident. Invitations still work.",
    default: true,
  }),

  "registration.defaultRole": enumSetting({
    key: "registration.defaultRole",
    category: SettingCategory.Registration,
    label: "Default role for new signups",
    description:
      "The role granted to an account created through public registration. Never read from the request body.",
    default: UserRole.Customer,
    options: SIGNUP_ROLES,
  }),

  "registration.emailDomainAllowlist": stringListSetting({
    key: "registration.emailDomainAllowlist",
    category: SettingCategory.Registration,
    label: "Signup email domain allowlist",
    description:
      "Only these email domains may self-register. Leave empty to accept any domain.",
    default: [],
    maxItems: 200,
  }),

  "registration.approvalRequired": booleanSetting({
    key: "registration.approvalRequired",
    category: SettingCategory.Registration,
    label: "Require admin approval for new signups",
    description:
      "New accounts are created inactive and cannot sign in until an admin approves them.",
    default: false,
  }),
} as const;

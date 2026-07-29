/**
 * The resolution cascade: organization override, then platform setting, then
 * registry default.
 *
 * Written once, here, because every place it was written by hand drifted. An
 * org edits `autoApproveAfterHours` to 24 while the code scheduling the
 * auto-approve uses its own 48h constant and never reads the org. An invitation
 * expiry reads `org.invitationExpiresInDays || 1`, so a deliberate `0` silently
 * becomes 1. Both are the same mistake, and neither is possible through this
 * function: it reads the org field the registry declares, and it uses `??` at
 * every step, so a stored `0` or `false` survives.
 */

import { SettingKey, SettingValue, getSettingDefinition } from "./registry";
import { platformSettings } from "./store";

/**
 * Anything with the org fields on it. Deliberately loose: services hold their
 * own local replica of the organization document and none of them share a type.
 */
export type OrganizationOverrides =
  | Record<string, unknown>
  | { toObject(): Record<string, unknown> }
  | null
  | undefined;

const readOrgField = (org: OrganizationOverrides, field: string): unknown => {
  if (!org) return undefined;
  const source =
    typeof (org as { toObject?: unknown }).toObject === "function"
      ? (org as { toObject(): Record<string, unknown> }).toObject()
      : (org as Record<string, unknown>);
  return source[field];
};

/**
 * The value in force for an organization.
 *
 * Falls back to `resolveSetting(key)`, the platform value, when the setting
 * declares no org field, when no org is passed, or when the org has not set one.
 */
export function resolveSetting<K extends SettingKey>(
  key: K,
  org?: OrganizationOverrides,
): SettingValue<K> {
  const definition = getSettingDefinition(key);
  const platformValue = platformSettings.get(key);

  if (!definition?.orgField) return platformValue;

  const orgValue = readOrgField(org, definition.orgField);
  return (orgValue ?? platformValue) as SettingValue<K>;
}

/** Which tier supplied the value. For the admin UI and for debugging. */
export type SettingSource = "organization" | "platform" | "default";

export function resolveSettingWithSource<K extends SettingKey>(
  key: K,
  org?: OrganizationOverrides,
): { value: SettingValue<K>; source: SettingSource } {
  const definition = getSettingDefinition(key);

  if (definition?.orgField) {
    const orgValue = readOrgField(org, definition.orgField);
    if (orgValue !== undefined && orgValue !== null) {
      return { value: orgValue as SettingValue<K>, source: "organization" };
    }
  }

  return {
    value: platformSettings.get(key),
    source: platformSettings.isOverridden(key) ? "platform" : "default",
  };
}

/**
 * The write path. Used by the platform settings API in organizations, which is
 * the only writer.
 *
 * Writes are deliberately thin: validate against the registry, persist, and
 * hand the caller the before/after pair so it can record an audit entry and
 * publish the change. Auditing and publishing are not done here, because a
 * write that succeeds but is not announced is worse than one that fails.
 */

import { SettingKey, getSettingDefinition, isSettingKey } from "./registry";
import { PlatformSetting } from "./models/platform-setting";
import { platformSettings } from "./store";
import { validateSettingValue } from "./validate";

export class SettingValidationError extends Error {
  constructor(
    readonly key: string,
    message: string,
  ) {
    super(message);
    this.name = "SettingValidationError";
  }
}

export interface SettingWriteResult {
  key: SettingKey;
  /** The value in force before the write: stored override or registry default. */
  before: unknown;
  after: unknown;
  /** False when the new value matched the old one and nothing was written. */
  changed: boolean;
}

/**
 * Set one setting.
 *
 * Throws `SettingValidationError` for an unknown key or a value the registry
 * rejects. Refreshes this process's cache before returning, so the writer sees
 * its own write without waiting for the event to come back around.
 */
export async function writePlatformSetting(
  key: string,
  rawValue: unknown,
  updatedBy?: string,
): Promise<SettingWriteResult> {
  if (!isSettingKey(key)) {
    throw new SettingValidationError(key, `Unknown setting '${key}'.`);
  }

  const definition = getSettingDefinition(key)!;
  const result = validateSettingValue(definition, rawValue);
  if (!result.valid) {
    throw new SettingValidationError(key, result.error!);
  }

  const before = platformSettings.get(key);
  const after = result.value;

  if (JSON.stringify(before) === JSON.stringify(after)) {
    return { key, before, after, changed: false };
  }

  await PlatformSetting.findOneAndUpdate(
    { key },
    { key, value: after, updatedBy },
    { upsert: true, new: true },
  ).exec();

  await platformSettings.refresh();

  return { key, before, after, changed: true };
}

/**
 * Clear a stored override so the key falls back to its registry default.
 *
 * Deletes the document rather than writing the default into it: an override
 * that happens to equal today's default would otherwise pin the key and silently
 * ignore a future change to that default.
 */
export async function resetPlatformSetting(
  key: string,
  updatedBy?: string,
): Promise<SettingWriteResult> {
  if (!isSettingKey(key)) {
    throw new SettingValidationError(key, `Unknown setting '${key}'.`);
  }

  const before = platformSettings.get(key);
  const wasOverridden = platformSettings.isOverridden(key);

  if (!wasOverridden) {
    return { key, before, after: before, changed: false };
  }

  await PlatformSetting.deleteOne({ key }).exec();
  await platformSettings.refresh();

  return { key, before, after: platformSettings.get(key), changed: true };
}

/** Set several settings in one request. Validates all before writing any, so a
 *  rejected value cannot leave the batch half applied. */
export async function writePlatformSettings(
  updates: Record<string, unknown>,
  updatedBy?: string,
): Promise<SettingWriteResult[]> {
  for (const [key, value] of Object.entries(updates)) {
    if (!isSettingKey(key)) {
      throw new SettingValidationError(key, `Unknown setting '${key}'.`);
    }
    const result = validateSettingValue(getSettingDefinition(key)!, value);
    if (!result.valid) throw new SettingValidationError(key, result.error!);
  }

  const results: SettingWriteResult[] = [];
  for (const [key, value] of Object.entries(updates)) {
    results.push(await writePlatformSetting(key, value, updatedBy));
  }
  return results;
}

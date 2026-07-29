/**
 * Validation for stored setting values.
 *
 * Runs in two places, on purpose: on the write path so a bad value is rejected
 * at the API, and on the read path so a value that predates a tightened
 * definition falls back to the default instead of poisoning every consumer.
 */

import { SettingDefinition, SettingType } from "./types";

export interface ValidationResult {
  valid: boolean;
  /** Set when invalid. Safe to show to an admin. */
  error?: string;
  /** The value to store, coerced where coercion is unambiguous. */
  value?: unknown;
}

const invalid = (error: string): ValidationResult => ({ valid: false, error });

export function validateSettingValue(
  definition: SettingDefinition,
  raw: unknown,
): ValidationResult {
  if (raw === null || raw === undefined) {
    return invalid("Value is required. Reset the setting to clear it.");
  }

  switch (definition.type) {
    case SettingType.Number: {
      // Accept numeric strings: HTML number inputs and query params send them.
      const value = typeof raw === "string" ? Number(raw) : raw;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return invalid("Must be a number.");
      }
      if (definition.integer && !Number.isInteger(value)) {
        return invalid("Must be a whole number.");
      }
      if (definition.min !== undefined && value < definition.min) {
        return invalid(`Must be at least ${definition.min}.`);
      }
      if (definition.max !== undefined && value > definition.max) {
        return invalid(`Must be at most ${definition.max}.`);
      }
      return { valid: true, value };
    }

    case SettingType.Boolean: {
      if (typeof raw === "boolean") return { valid: true, value: raw };
      if (raw === "true") return { valid: true, value: true };
      if (raw === "false") return { valid: true, value: false };
      return invalid("Must be true or false.");
    }

    case SettingType.String: {
      if (typeof raw !== "string") return invalid("Must be text.");
      if (definition.maxLength && raw.length > definition.maxLength) {
        return invalid(`Must be ${definition.maxLength} characters or fewer.`);
      }
      if (definition.pattern && !new RegExp(definition.pattern).test(raw)) {
        return invalid("Does not match the required format.");
      }
      return { valid: true, value: raw };
    }

    case SettingType.Enum: {
      if (typeof raw !== "string" || !definition.options.includes(raw)) {
        return invalid(`Must be one of: ${definition.options.join(", ")}.`);
      }
      return { valid: true, value: raw };
    }

    case SettingType.StringList: {
      if (!Array.isArray(raw) || raw.some((i) => typeof i !== "string")) {
        return invalid("Must be a list of text values.");
      }
      if (definition.maxItems && raw.length > definition.maxItems) {
        return invalid(`Must have ${definition.maxItems} entries or fewer.`);
      }
      // Trim and drop blanks, so a trailing empty row in the UI is not stored.
      const value = (raw as string[]).map((i) => i.trim()).filter(Boolean);
      return { valid: true, value };
    }
  }
}

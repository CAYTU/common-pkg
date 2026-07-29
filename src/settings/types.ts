/**
 * The vocabulary a platform setting is declared in.
 *
 * A setting is declared once, in the registry, and that declaration carries
 * everything anyone needs: its type, its default, how to validate it, and how
 * to label it in the admin UI. Nothing downstream re-states any of it.
 */

/** How a value is stored, validated and rendered. */
export enum SettingType {
  Number = "number",
  Boolean = "boolean",
  String = "string",
  /** A fixed set of allowed strings. */
  Enum = "enum",
  /** An ordered list of free-form strings. */
  StringList = "string_list",
}

/** Groups settings into sections in the admin UI. */
export enum SettingCategory {
  Auth = "auth",
  Registration = "registration",
  Billing = "billing",
  Fleet = "fleet",
  Avatars = "avatars",
  Tasks = "tasks",
  Licensing = "licensing",
  Platform = "platform",
}

/** Unit hint for the admin UI. Purely presentational. */
export type SettingUnit =
  | "minutes"
  | "hours"
  | "days"
  | "seconds"
  | "milliseconds"
  | "credits"
  | "percent"
  | "attempts"
  | "requests";

interface BaseSettingDefinition {
  /** Dotted, namespaced, stable. Renaming a key orphans its stored value. */
  key: string;
  category: SettingCategory;
  /** Short admin-UI label. */
  label: string;
  /** What the value does and what changing it costs. Shown in the admin UI. */
  description: string;
  unit?: SettingUnit;
  /**
   * The organization field that overrides this setting for a single org, when
   * one exists. `resolveSetting` reads it; without it a setting is platform-only.
   */
  orgField?: string;
  /**
   * True when the running process reads this once at startup and a change only
   * lands on restart. The admin UI warns before saving.
   */
  requiresRestart?: boolean;
  /**
   * Served by the public settings endpoint, which is readable by anyone,
   * including visitors who are not signed in. The signup and password rules
   * have to render on the register page, before any session exists.
   *
   * So this is a real trust boundary, not a convenience flag. Opt in only for
   * values that would be harmless on a public page: the credit rate, the map
   * centre, the password bounds. Never a rate limit, a lockout threshold, an
   * MFA policy or a domain allowlist, all of which tell an attacker exactly
   * what they are up against.
   */
  clientVisible?: boolean;
}

export interface NumberSettingDefinition extends BaseSettingDefinition {
  type: SettingType.Number;
  default: number;
  min?: number;
  max?: number;
  /** Reject fractions. Counts, attempts and TTLs are all integers. */
  integer?: boolean;
}

export interface BooleanSettingDefinition extends BaseSettingDefinition {
  type: SettingType.Boolean;
  default: boolean;
}

export interface StringSettingDefinition extends BaseSettingDefinition {
  type: SettingType.String;
  default: string;
  maxLength?: number;
  /** Serialized so the definition stays JSON-safe for the admin UI. */
  pattern?: string;
}

export interface EnumSettingDefinition extends BaseSettingDefinition {
  type: SettingType.Enum;
  default: string;
  options: readonly string[];
}

export interface StringListSettingDefinition extends BaseSettingDefinition {
  type: SettingType.StringList;
  default: string[];
  maxItems?: number;
}

export type SettingDefinition =
  | NumberSettingDefinition
  | BooleanSettingDefinition
  | StringSettingDefinition
  | EnumSettingDefinition
  | StringListSettingDefinition;

// ─── Declaration helpers ──────────────────────────────────────
//
// These exist for their return types as much as their bodies: annotating the
// return widens `default: 15` to `number`, so `getSetting()` hands callers a
// `number` rather than the literal `15`.

export const numberSetting = (
  def: Omit<NumberSettingDefinition, "type">,
): NumberSettingDefinition => ({ type: SettingType.Number, ...def });

export const booleanSetting = (
  def: Omit<BooleanSettingDefinition, "type">,
): BooleanSettingDefinition => ({ type: SettingType.Boolean, ...def });

export const stringSetting = (
  def: Omit<StringSettingDefinition, "type">,
): StringSettingDefinition => ({ type: SettingType.String, ...def });

export const enumSetting = (
  def: Omit<EnumSettingDefinition, "type">,
): EnumSettingDefinition => ({ type: SettingType.Enum, ...def });

export const stringListSetting = (
  def: Omit<StringListSettingDefinition, "type">,
): StringListSettingDefinition => ({ type: SettingType.StringList, ...def });

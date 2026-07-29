/**
 * The platform settings registry: the single declaration of every global
 * policy value on the platform.
 *
 * A setting exists here or it does not exist. The declaration carries the
 * default, so a service with no database connection, a fresh install, or a
 * store that has not loaded yet all behave exactly as the hardcoded constant
 * used to. Stored values are an override on top, never a prerequisite.
 */

import { AUTH_SETTINGS } from "./definitions/auth";
import { BILLING_SETTINGS } from "./definitions/billing";
import { OPERATIONS_SETTINGS } from "./definitions/operations";
import { PLATFORM_DEFAULTS_SETTINGS } from "./definitions/platform";
import { SettingCategory, SettingDefinition } from "./types";

export const SETTINGS_REGISTRY = {
  ...AUTH_SETTINGS,
  ...BILLING_SETTINGS,
  ...OPERATIONS_SETTINGS,
  ...PLATFORM_DEFAULTS_SETTINGS,
} as const;

/** Every valid setting key. Anything else is a compile error. */
export type SettingKey = keyof typeof SETTINGS_REGISTRY;

/** The value type a key holds, derived from its declared default. */
export type SettingValue<K extends SettingKey> =
  (typeof SETTINGS_REGISTRY)[K]["default"];

/** A full snapshot: every key, resolved. */
export type SettingsSnapshot = {
  [K in SettingKey]: SettingValue<K>;
};

const definitions = Object.values(
  SETTINGS_REGISTRY,
) as unknown as SettingDefinition[];

export const isSettingKey = (key: string): key is SettingKey =>
  Object.prototype.hasOwnProperty.call(SETTINGS_REGISTRY, key);

export const getSettingDefinition = (
  key: string,
): SettingDefinition | undefined =>
  isSettingKey(key)
    ? (SETTINGS_REGISTRY[key] as unknown as SettingDefinition)
    : undefined;

export const listSettingDefinitions = (): SettingDefinition[] => [
  ...definitions,
];

export const listSettingDefinitionsByCategory = (
  category: SettingCategory,
): SettingDefinition[] => definitions.filter((d) => d.category === category);

/** The settings any signed-in user may read. See `clientVisible`. */
export const listClientVisibleDefinitions = (): SettingDefinition[] =>
  definitions.filter((d) => d.clientVisible);

/** Every key's declared default. The floor the store falls back to. */
export const defaultSettings = (): SettingsSnapshot =>
  definitions.reduce(
    (acc, definition) => {
      acc[definition.key] = definition.default;
      return acc;
    },
    {} as Record<string, unknown>,
  ) as SettingsSnapshot;

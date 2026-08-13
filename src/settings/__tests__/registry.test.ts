import {
  SETTINGS_REGISTRY,
  defaultSettings,
  getSettingDefinition,
  isSettingKey,
  listSettingDefinitions,
} from "../registry";
import { SettingType } from "../types";

describe("settings registry", () => {
  it("keys the registry by each definition's own key", () => {
    for (const [key, definition] of Object.entries(SETTINGS_REGISTRY)) {
      expect(definition.key).toBe(key);
    }
  });

  it("gives every setting a label and a description", () => {
    for (const definition of listSettingDefinitions()) {
      expect(definition.label.length).toBeGreaterThan(0);
      expect(definition.description.length).toBeGreaterThan(0);
    }
  });

  it("declares defaults that match their own declared type", () => {
    for (const definition of listSettingDefinitions()) {
      switch (definition.type) {
        case SettingType.Number:
          expect(typeof definition.default).toBe("number");
          break;
        case SettingType.Boolean:
          expect(typeof definition.default).toBe("boolean");
          break;
        case SettingType.String:
          expect(typeof definition.default).toBe("string");
          break;
        case SettingType.Enum:
          expect(definition.options).toContain(definition.default);
          break;
        case SettingType.StringList:
          expect(Array.isArray(definition.default)).toBe(true);
          break;
      }
    }
  });

  it("declares numeric defaults inside their own bounds", () => {
    for (const definition of listSettingDefinitions()) {
      if (definition.type !== SettingType.Number) continue;
      if (definition.min !== undefined) {
        expect(definition.default).toBeGreaterThanOrEqual(definition.min);
      }
      if (definition.max !== undefined) {
        expect(definition.default).toBeLessThanOrEqual(definition.max);
      }
    }
  });

  it("recognises registry keys and rejects anything else", () => {
    expect(isSettingKey("auth.accessTokenTtlMinutes")).toBe(true);
    expect(isSettingKey("auth.notARealSetting")).toBe(false);
    expect(getSettingDefinition("auth.notARealSetting")).toBeUndefined();
  });

  it("preserves the values the migrated constants used to hold", () => {
    const defaults = defaultSettings();

    // Each of these replaces a literal that was in the code. Changing one here
    // changes production behaviour, so it should fail this test first.
    expect(defaults["auth.accessTokenTtlMinutes"]).toBe(15);
    expect(defaults["auth.sessionLifetimeDays"]).toBe(7);
    expect(defaults["auth.lockoutMaxAttempts"]).toBe(5);
    expect(defaults["auth.lockoutDurationMinutes"]).toBe(15);
    expect(defaults["auth.twoFactorChallengeMinutes"]).toBe(5);
    expect(defaults["auth.passwordMinLength"]).toBe(6);
    expect(defaults["auth.passwordMaxLength"]).toBe(20);
    expect(defaults["billing.creditsPerUsd"]).toBe(1);
    expect(defaults["billing.freeSignupCredits"]).toBe(5);
    expect(defaults["billing.creditToXofRate"]).toBe(10);
    expect(defaults["fleet.heartbeatTtlSeconds"]).toBe(300);
    expect(defaults["tasks.exhaustedAutoCancelSeconds"]).toBe(780);
    expect(defaults["avatars.idleRestartMinutes"]).toBe(20);
    expect(defaults["platform.defaultMapCenterLat"]).toBe(14.7167);
    expect(defaults["platform.defaultMapCenterLng"]).toBe(-17.4677);
  });

  // A default outside the vocabulary would seed every new plan with a flag the
  // license checks reject.
  it("keeps the default licence features inside the licensable set", () => {
    const defaults = defaultSettings();
    for (const feature of defaults["licensing.defaultFeatures"]) {
      expect(defaults["licensing.knownFeatures"]).toContain(feature);
    }
  });
});

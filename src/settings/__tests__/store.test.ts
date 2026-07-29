import { PlatformSettingsStore, platformSettings } from "../store";
import { resolveSetting, resolveSettingWithSource } from "../resolve";

describe("PlatformSettingsStore", () => {
  afterEach(() => platformSettings.resetForTesting());

  it("serves registry defaults before anything has loaded", () => {
    expect(platformSettings.isLoaded).toBe(false);
    expect(platformSettings.get("auth.lockoutMaxAttempts")).toBe(5);
  });

  it("serves a stored override once it is loaded", () => {
    platformSettings.setForTesting({ "auth.lockoutMaxAttempts": 3 });
    expect(platformSettings.get("auth.lockoutMaxAttempts")).toBe(3);
    expect(platformSettings.isOverridden("auth.lockoutMaxAttempts")).toBe(true);
  });

  it("honours a stored zero rather than falling back", () => {
    // The bug this store exists to prevent: `||` would turn this back into 5.
    platformSettings.setForTesting({ "billing.freeSignupCredits": 0 });
    expect(platformSettings.get("billing.freeSignupCredits")).toBe(0);
  });

  it("honours a stored false rather than falling back", () => {
    platformSettings.setForTesting({ "registration.selfSignupEnabled": false });
    expect(platformSettings.get("registration.selfSignupEnabled")).toBe(false);
  });

  it("merges overrides over defaults in a snapshot", () => {
    platformSettings.setForTesting({ "auth.accessTokenTtlMinutes": 5 });
    const snapshot = platformSettings.snapshot();

    expect(snapshot["auth.accessTokenTtlMinutes"]).toBe(5);
    expect(snapshot["auth.sessionLifetimeDays"]).toBe(7);
  });

  it("ignores a key that is not in the registry", () => {
    platformSettings.setForTesting({ "auth.retired": 1 } as never);
    expect(platformSettings.isOverridden("auth.retired")).toBe(false);
  });

  it("does not leak state between stores", () => {
    const other = new PlatformSettingsStore();
    platformSettings.setForTesting({ "auth.lockoutMaxAttempts": 3 });
    expect(other.get("auth.lockoutMaxAttempts")).toBe(5);
  });
});

describe("resolveSetting", () => {
  afterEach(() => platformSettings.resetForTesting());

  it("prefers the organization value over the platform value", () => {
    platformSettings.setForTesting({ "tasks.autoApproveAfterHours": 36 });
    expect(
      resolveSetting("tasks.autoApproveAfterHours", {
        autoApproveAfterHours: 12,
      }),
    ).toBe(12);
  });

  it("falls back to the platform value when the org has not set one", () => {
    platformSettings.setForTesting({ "tasks.autoApproveAfterHours": 36 });
    expect(resolveSetting("tasks.autoApproveAfterHours", {})).toBe(36);
  });

  it("falls back to the registry default when neither tier has a value", () => {
    expect(resolveSetting("tasks.autoApproveAfterHours", null)).toBe(24);
  });

  it("honours an organization value of zero", () => {
    // `org.invitationExpiresInDays || 1` turned a deliberate 0 into 1.
    expect(
      resolveSetting("tasks.invitationExpiresInDays", {
        invitationExpiresInDays: 0,
      }),
    ).toBe(0);
  });

  it("ignores the organization for a setting with no org field", () => {
    expect(
      resolveSetting("auth.lockoutMaxAttempts", { lockoutMaxAttempts: 99 }),
    ).toBe(5);
  });

  it("reads through a Mongoose document rather than its own properties", () => {
    const doc = { toObject: () => ({ autoApproveAfterHours: 8 }) };
    expect(resolveSetting("tasks.autoApproveAfterHours", doc)).toBe(8);
  });

  it("reports which tier supplied the value", () => {
    expect(resolveSettingWithSource("tasks.autoApproveAfterHours")).toEqual({
      value: 24,
      source: "default",
    });

    platformSettings.setForTesting({ "tasks.autoApproveAfterHours": 36 });
    expect(resolveSettingWithSource("tasks.autoApproveAfterHours")).toEqual({
      value: 36,
      source: "platform",
    });

    expect(
      resolveSettingWithSource("tasks.autoApproveAfterHours", {
        autoApproveAfterHours: 12,
      }),
    ).toEqual({ value: 12, source: "organization" });
  });
});

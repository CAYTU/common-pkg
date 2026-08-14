import { getSettingDefinition } from "../registry";
import { validateSettingValue } from "../validate";

const def = (key: string) => getSettingDefinition(key)!;

describe("validateSettingValue", () => {
  it("accepts a number inside its bounds", () => {
    const result = validateSettingValue(def("auth.lockoutMaxAttempts"), 8);
    expect(result).toEqual({ valid: true, value: 8 });
  });

  it("coerces a numeric string, since form inputs send them", () => {
    const result = validateSettingValue(def("auth.lockoutMaxAttempts"), "8");
    expect(result).toEqual({ valid: true, value: 8 });
  });

  it("rejects a number below the minimum", () => {
    const result = validateSettingValue(def("auth.lockoutMaxAttempts"), 0);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("at least 1");
  });

  it("rejects a number above the maximum", () => {
    const result = validateSettingValue(
      def("auth.accessTokenTtlMinutes"),
      5000,
    );
    expect(result.valid).toBe(false);
  });

  it("rejects a fraction where a whole number is required", () => {
    const result = validateSettingValue(def("auth.lockoutMaxAttempts"), 2.5);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("whole number");
  });

  it("allows a fraction where one is not", () => {
    expect(validateSettingValue(def("billing.usdPerXof"), 0.0015).valid).toBe(
      true,
    );
  });

  it("rejects a non-numeric value", () => {
    expect(
      validateSettingValue(def("auth.lockoutMaxAttempts"), "soon").valid,
    ).toBe(false);
    expect(
      validateSettingValue(def("auth.lockoutMaxAttempts"), NaN).valid,
    ).toBe(false);
  });

  it("accepts booleans and their string forms", () => {
    const definition = def("registration.selfSignupEnabled");
    expect(validateSettingValue(definition, false).value).toBe(false);
    expect(validateSettingValue(definition, "true").value).toBe(true);
    expect(validateSettingValue(definition, "yes").valid).toBe(false);
  });

  it("restricts an enum to its declared options", () => {
    const definition = def("registration.defaultRole");
    expect(validateSettingValue(definition, "customer").valid).toBe(true);
    expect(validateSettingValue(definition, "super-admin").valid).toBe(false);
  });

  it("trims blanks out of a string list", () => {
    const result = validateSettingValue(def("licensing.knownFeatures"), [
      "teleop",
      "  autonomy  ",
      "",
    ]);
    expect(result.value).toEqual(["teleop", "autonomy"]);
  });

  it("rejects a list holding anything but strings", () => {
    expect(
      validateSettingValue(def("licensing.knownFeatures"), ["teleop", 3]).valid,
    ).toBe(false);
  });

  it("accepts the known-limits vocabulary as a string list", () => {
    const result = validateSettingValue(def("licensing.knownLimits"), [
      "users",
      "blocs",
    ]);
    expect(result.valid).toBe(true);
    expect(result.value).toEqual(["users", "blocs"]);
  });

  it("rejects null rather than storing it", () => {
    // An absent document means "use the default". Storing null would be a
    // second way to say the same thing, and the read path would have to guess.
    expect(
      validateSettingValue(def("auth.lockoutMaxAttempts"), null).valid,
    ).toBe(false);
  });
});

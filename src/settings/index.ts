/**
 * Platform settings: global policy values that can be changed without a deploy.
 *
 * Reading one:
 *
 *   import { getSetting } from "@caytu/shared/settings";
 *   const attempts = getSetting("auth.lockoutMaxAttempts");
 *
 * Reading one that an organization may override:
 *
 *   const hours = resolveSetting("tasks.autoApproveAfterHours", org);
 *
 * Wiring a service up, at boot, after Mongoose connects:
 *
 *   await loadPlatformSettings();
 *   await watchPlatformSettings(nats.client, "avatars-srv");
 */

export * from "./types";
export * from "./registry";
export * from "./validate";
export * from "./store";
export * from "./resolve";
export * from "./writer";
export * from "./events";
export * from "./models/platform-setting";

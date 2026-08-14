/**
 * Fleet, task and avatar thresholds. Live-ops tuning.
 *
 * These are the numbers you want to reach for while a rollout is going badly,
 * which is exactly when a deploy is the thing you least want to do.
 */

import { SettingCategory, numberSetting, stringListSetting } from "../types";

export const OPERATIONS_SETTINGS = {
  "fleet.heartbeatTtlSeconds": numberSetting({
    key: "fleet.heartbeatTtlSeconds",
    category: SettingCategory.Fleet,
    label: "Device heartbeat TTL",
    description:
      "How long a device heartbeat stays cached before the fleet treats the device as offline. Raise it when a flaky network is producing false offline alerts.",
    unit: "seconds",
    default: 5 * 60,
    min: 10,
    max: 24 * 60 * 60,
    integer: true,
  }),

  "fleet.enrollmentTokenRateMax": numberSetting({
    key: "fleet.enrollmentTokenRateMax",
    category: SettingCategory.Fleet,
    label: "Enrollment token requests per window",
    description:
      "Enrollment tokens a single device may request per window. Lower it to throttle a device stuck in a provisioning loop.",
    unit: "requests",
    default: 10,
    min: 1,
    max: 10_000,
    integer: true,
  }),

  "fleet.enrollmentTokenRateWindowSeconds": numberSetting({
    key: "fleet.enrollmentTokenRateWindowSeconds",
    category: SettingCategory.Fleet,
    label: "Enrollment token rate window",
    description: "The window enrollment token requests are counted over.",
    unit: "seconds",
    default: 600,
    min: 1,
    max: 24 * 60 * 60,
    integer: true,
  }),

  "fleet.enrollRateMax": numberSetting({
    key: "fleet.enrollRateMax",
    category: SettingCategory.Fleet,
    label: "Enrollment attempts per window",
    description:
      "Enrollment attempts allowed per device per window. The first thing to turn down during a bad fleet rollout.",
    unit: "requests",
    default: 5,
    min: 1,
    max: 10_000,
    integer: true,
  }),

  "fleet.enrollRateWindowSeconds": numberSetting({
    key: "fleet.enrollRateWindowSeconds",
    category: SettingCategory.Fleet,
    label: "Enrollment rate window",
    description: "The window enrollment attempts are counted over.",
    unit: "seconds",
    default: 60,
    min: 1,
    max: 24 * 60 * 60,
    integer: true,
  }),

  "tasks.exhaustedAutoCancelSeconds": numberSetting({
    key: "tasks.exhaustedAutoCancelSeconds",
    category: SettingCategory.Tasks,
    label: "Auto-cancel an exhausted task after",
    description:
      "An exhausted task older than this is cancelled automatically. This is a business rule, and it used to be the bare literal 780.",
    unit: "seconds",
    default: 13 * 60,
    min: 30,
    max: 7 * 24 * 60 * 60,
    integer: true,
  }),

  "tasks.autoApproveAfterHours": numberSetting({
    key: "tasks.autoApproveAfterHours",
    category: SettingCategory.Tasks,
    label: "Auto-approve a completed task after",
    description:
      "How long a task owner has to approve or reject a completion before it approves itself. An organization may override this for its own workspace.",
    unit: "hours",
    default: 24,
    min: 1,
    max: 30 * 24,
    orgField: "autoApproveAfterHours",
  }),

  "tasks.invitationExpiresInDays": numberSetting({
    key: "tasks.invitationExpiresInDays",
    category: SettingCategory.Tasks,
    label: "Organization invitation validity",
    description:
      "How long a member invitation link stays usable. An organization may override this for its own workspace.",
    unit: "days",
    default: 1,
    min: 1,
    max: 365,
    integer: true,
    orgField: "invitationExpiresInDays",
  }),

  "avatars.trackerPollSeconds": numberSetting({
    key: "avatars.trackerPollSeconds",
    category: SettingCategory.Avatars,
    label: "Avatar tracker poll interval",
    description:
      "How often the tracker polls an avatar instance for activity. Shorter intervals detect a stall sooner and cost more CloudWatch reads.",
    unit: "seconds",
    default: 5,
    min: 1,
    max: 300,
    integer: true,
    requiresRestart: true,
  }),

  "avatars.idleRestartMinutes": numberSetting({
    key: "avatars.idleRestartMinutes",
    category: SettingCategory.Avatars,
    label: "Restart an idle avatar after",
    description:
      "A running instance with no avatar activity for this long is restarted. Expressed in minutes rather than poll iterations so the log and the behaviour cannot disagree.",
    unit: "minutes",
    default: 20,
    min: 1,
    max: 24 * 60,
  }),

  "licensing.knownFeatures": stringListSetting({
    key: "licensing.knownFeatures",
    category: SettingCategory.Licensing,
    label: "Licensable device features",
    description:
      "The feature vocabulary a license request may ask for. Anything else fails the check, because a typo in a signed, non-revocable token cannot be taken back. Shipping a new licensable feature is an edit here, not a two-service deploy.",
    default: [
      "teleop",
      "autonomy",
      "fleet-analytics",
      "offline-mode",
      // Client Platform features.
      "automation",
      "ai",
      "ai.vision",
      "automation.vision",
      "automation.ai-gen",
      "widgets.ids",
      // Caytu Stack services that require a license flag to run. Names match
      // the service names in the stack directly so a token reader can pair a
      // flag to a service without a translation table. Adaptors, brokers and
      // the video restreamer (mqtt-proxy, mqtt-broker, go2rtc, middleware,
      // zigbee2mqtt, dlms-bridge, ajax-bridge, hikvision-ax-bridge) run
      // unlicensed and are not listed here.
      "iot-controller",
      "data-logger",
      "auto-control",
      "events-tracker",
      "iot-stream",
      "caytu-controller",
      "caytu-stream",
      "telepresence-controller",
    ],
    maxItems: 100,
  }),

  "licensing.knownLimits": stringListSetting({
    key: "licensing.knownLimits",
    category: SettingCategory.Licensing,
    label: "Licensable numeric limits",
    description:
      "The vocabulary of numeric caps a license may carry in payload.limits{}. -1 or an omitted key means unlimited. Unknown keys fail the check for the same reason as unknown features: a signed, non-revocable token cannot correct a typo after the fact.",
    default: ["users", "blocs"],
    maxItems: 32,
  }),

  "licensing.defaultFeatures": stringListSetting({
    key: "licensing.defaultFeatures",
    category: SettingCategory.Licensing,
    label: "Default features on a new Enterprise plan",
    description:
      "Flags a new Enterprise plan starts with. Only a starting point: the plan owns its own list once saved, so changing this never alters a plan that already exists. Keep it a subset of the licensable features above.",
    default: [],
    maxItems: 100,
  }),
} as const;

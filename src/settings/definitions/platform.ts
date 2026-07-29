/**
 * Platform-wide presentation defaults.
 *
 * Small, but they are the values a new deployment in a new region has to change
 * first, and today changing them means a frontend rebuild.
 */

import { SettingCategory, numberSetting } from "../types";

export const PLATFORM_DEFAULTS_SETTINGS = {
  "platform.defaultMapCenterLat": numberSetting({
    key: "platform.defaultMapCenterLat",
    clientVisible: true,
    category: SettingCategory.Platform,
    label: "Default map latitude",
    description:
      "Where every map opens before it has a location of its own. Serving it from here is what stops one map opening on Dakar and another on San Francisco.",
    default: 14.7167,
    min: -90,
    max: 90,
  }),

  "platform.defaultMapCenterLng": numberSetting({
    key: "platform.defaultMapCenterLng",
    clientVisible: true,
    category: SettingCategory.Platform,
    label: "Default map longitude",
    description: "Longitude half of the default map centre.",
    default: -17.4677,
    min: -180,
    max: 180,
  }),

  "platform.defaultMapZoom": numberSetting({
    key: "platform.defaultMapZoom",
    clientVisible: true,
    category: SettingCategory.Platform,
    label: "Default map zoom",
    description:
      "Zoom level a map opens at when it has no location of its own.",
    default: 14,
    min: 1,
    max: 20,
    integer: true,
  }),

  "platform.auditLogRetentionDays": numberSetting({
    key: "platform.auditLogRetentionDays",
    category: SettingCategory.Platform,
    label: "Audit log retention",
    description:
      "How long expiring audit records are kept. Applies to authentication events only; settings changes are kept indefinitely and are not affected by this. Changing it affects records written from now on, not ones already stored.",
    unit: "days",
    default: 90,
    min: 1,
    max: 3650,
    integer: true,
  }),
} as const;

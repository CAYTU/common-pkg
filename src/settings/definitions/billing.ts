/**
 * Money. Rates, grants and warning thresholds.
 *
 * The credit-per-dollar rate is here because it drifted in production: the buy
 * panel claimed 10 credits per dollar while the backend granted 1, so a
 * customer asking for 5,000 credits was charged $500 and granted 500. Serving
 * one value to both ends kills that whole bug class.
 */

import { SettingCategory, numberSetting } from "../types";

export const BILLING_SETTINGS = {
  "billing.creditsPerUsd": numberSetting({
    key: "billing.creditsPerUsd",
    clientVisible: true,
    category: SettingCategory.Billing,
    label: "Credits per US dollar",
    description:
      "The credit grant for one dollar charged. The purchase UI, auto top-up and the currency converter all read this, so it cannot drift between them.",
    unit: "credits",
    default: 1,
    min: 0.0001,
  }),

  "billing.usdPerEur": numberSetting({
    key: "billing.usdPerEur",
    category: SettingCategory.Billing,
    label: "US dollars per euro",
    description:
      "Exchange rate used when converting a euro amount to credit units.",
    default: 1.2,
    min: 0.0001,
  }),

  "billing.usdPerXof": numberSetting({
    key: "billing.usdPerXof",
    category: SettingCategory.Billing,
    label: "US dollars per CFA franc",
    description:
      "Exchange rate used when converting a CFA franc amount to credit units.",
    default: 0.0015,
    min: 0.0000001,
  }),

  "billing.creditToXofRate": numberSetting({
    key: "billing.creditToXofRate",
    category: SettingCategory.Billing,
    label: "CFA francs per credit",
    description:
      "Payout rate applied when an approved operator task completion is converted to a CFA franc payout.",
    default: 10,
    min: 0.0001,
  }),

  "billing.freeSignupCredits": numberSetting({
    key: "billing.freeSignupCredits",
    category: SettingCategory.Billing,
    label: "Free credits on signup",
    description:
      "Credits granted to a newly created organization. Changing this affects new organizations only, never existing balances.",
    unit: "credits",
    default: 5,
    min: 0,
    max: 1_000_000,
  }),

  "billing.lowCreditWarnPercent": numberSetting({
    key: "billing.lowCreditWarnPercent",
    clientVisible: true,
    category: SettingCategory.Billing,
    label: "Low credit warning",
    description:
      "Warn when remaining credits fall below this share of the organization's initial grant. A percentage rather than a fixed count, so a large customer is warned at the same point as a small one.",
    unit: "percent",
    default: 20,
    min: 0,
    max: 100,
  }),

  "billing.criticalCreditWarnPercent": numberSetting({
    key: "billing.criticalCreditWarnPercent",
    clientVisible: true,
    category: SettingCategory.Billing,
    label: "Critical credit warning",
    description:
      "Escalate the warning when remaining credits fall below this share of the initial grant. Should be lower than the low credit warning.",
    unit: "percent",
    default: 5,
    min: 0,
    max: 100,
  }),
} as const;

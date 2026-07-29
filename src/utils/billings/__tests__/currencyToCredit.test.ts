import { platformSettings } from "../../../settings/store";
import { convertCurrencyToCreditUnits } from "../currencyToCredit";

describe("convertCurrencyToCreditUnits", () => {
  afterEach(() => platformSettings.resetForTesting());

  it("converts dollars one to one by default", () => {
    expect(convertCurrencyToCreditUnits(500, "USD")).toBe(500);
  });

  it("is case-insensitive about the currency", () => {
    // purchase-credit passes "usd" lowercase, which used to miss the rate table
    // and fall through to the unlisted-currency branch.
    expect(convertCurrencyToCreditUnits(500, "usd")).toBe(500);
    expect(convertCurrencyToCreditUnits(100, "eur")).toBe(120);
  });

  it("applies the configured euro rate", () => {
    expect(convertCurrencyToCreditUnits(100, "EUR")).toBe(120);

    platformSettings.setForTesting({ "billing.usdPerEur": 1.1 });
    expect(convertCurrencyToCreditUnits(100, "EUR")).toBe(110);
  });

  it("applies the configured CFA franc rate", () => {
    expect(convertCurrencyToCreditUnits(10_000, "XOF")).toBe(15);
  });

  it("applies the credits-per-dollar rate on top of the exchange rate", () => {
    platformSettings.setForTesting({ "billing.creditsPerUsd": 10 });

    expect(convertCurrencyToCreditUnits(500, "USD")).toBe(5000);
    expect(convertCurrencyToCreditUnits(100, "EUR")).toBe(1200);
  });

  it("treats an unlisted currency as dollars", () => {
    expect(convertCurrencyToCreditUnits(250, "GBP")).toBe(250);
  });
});

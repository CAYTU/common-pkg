import { getSetting } from "../../settings/store";

/**
 * Convert an amount in a given currency to credit units.
 *
 * The rates are platform settings rather than a literal map. They are exchange
 * rates and a product price: compiling them into a binary means a currency
 * move, or a change to what a dollar buys, needs a release. It also means the
 * frontend has to restate them, which is how the purchase UI came to claim 10
 * credits per dollar while this function granted 1.
 *
 * @param amount - The amount to convert
 * @param currency - The currency of the amount, case-insensitive
 *
 * @returns The amount in credit units, rounded to the nearest whole unit
 */
export const convertCurrencyToCreditUnits = (
  amount: number,
  currency: string,
): number => {
  const creditsPerUsd = getSetting("billing.creditsPerUsd");

  const usdPerUnit: { [key: string]: number } = {
    USD: 1,
    EUR: getSetting("billing.usdPerEur"),
    XOF: getSetting("billing.usdPerXof"),
  };

  // An unlisted currency is treated as dollars, which is what this did before.
  const rate = usdPerUnit[currency?.toUpperCase()] ?? 1;

  return Math.round(amount * rate * creditsPerUsd);
};

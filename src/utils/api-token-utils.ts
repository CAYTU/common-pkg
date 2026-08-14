import * as crypto from "crypto";
import * as bcrypt from "bcryptjs";

export interface GenerateTokenResult {
  plainToken: string;
  tokenHash: string;
  tokenPrefix: string;
  tokenLookup: string;
}

export class ApiTokenUtils {
  private static readonly PREFIX_LIVE = "ct_live_";
  private static readonly PREFIX_TEST = "ct_test_";
  private static readonly TOKEN_LENGTH = 64;

  // Generate new API token
  static async generate(
    environment: "production" | "development" = "production",
  ): Promise<GenerateTokenResult> {
    const prefix =
      environment === "production" ? this.PREFIX_LIVE : this.PREFIX_TEST;
    const randomBytes = crypto.randomBytes(this.TOKEN_LENGTH);
    const tokenSecret = randomBytes.toString("hex");
    const plainToken = `${prefix}${tokenSecret}`;

    // Hash for storage
    const salt = await bcrypt.genSalt(12);
    const tokenHash = await bcrypt.hash(plainToken, salt);

    return {
      plainToken,
      tokenHash,
      tokenPrefix: prefix,
      tokenLookup: this.lookup(plainToken),
    };
  }

  /**
   * A deterministic index for finding one token, not for proving it.
   *
   * bcrypt is salted, so a stored hash cannot be searched — without this, every
   * request has to bcrypt-compare against every active token, and bcrypt at cost
   * 12 is ~250ms a try. This narrows the search to one document; `verify` is
   * still what authenticates it.
   */
  static lookup(plainToken: string): string {
    return crypto.createHash("sha256").update(plainToken).digest("hex");
  }

  // Verify token against hash
  static async verify(plainToken: string, tokenHash: string): Promise<boolean> {
    try {
      return await bcrypt.compare(plainToken, tokenHash);
    } catch (error) {
      return false;
    }
  }

  // Check if token format is valid
  static isValidFormat(token: string): boolean {
    return (
      token.startsWith(this.PREFIX_LIVE) || token.startsWith(this.PREFIX_TEST)
    );
  }

  // Extract prefix from token
  static extractPrefix(token: string): string {
    if (token.startsWith(this.PREFIX_LIVE)) return this.PREFIX_LIVE;
    if (token.startsWith(this.PREFIX_TEST)) return this.PREFIX_TEST;
    return "";
  }
}

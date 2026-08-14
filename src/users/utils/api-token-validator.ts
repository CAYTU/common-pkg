import mongoose from "mongoose";
import { ApiToken, ApiTokenDoc } from "../models/api-tokens";
import { UserPayload, encryptor } from "../../utils/encryptor";
import { ApiTokenUtils } from "../../utils/api-token-utils";

/**
 * The fields of the token's owning user that end up on the request context.
 * Read straight off the collection rather than through a `User` model, so a
 * service that never registers one can still authenticate API tokens.
 */
interface TokenUser {
  _id: mongoose.Types.ObjectId;
  username: string;
  ownedOrganizationId?: mongoose.Types.ObjectId;
  rolesInOrganization?: {
    organizationId: mongoose.Types.ObjectId;
    roles: string[];
    allowedTaskTypes?: string[];
  }[];
  isVerified?: boolean;
  isCompleted?: boolean;
}

async function findTokenUser(
  userId: mongoose.Types.ObjectId,
): Promise<TokenUser | null> {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("No database connection for API token validation");
  }
  return db.collection<TokenUser>("users").findOne(
    { _id: userId },
    {
      projection: {
        username: 1,
        ownedOrganizationId: 1,
        rolesInOrganization: 1,
        isVerified: 1,
        isCompleted: 1,
      },
    },
  );
}

/**
 * Find the one token this plaintext could be.
 *
 * The lookup hash narrows it to a single document. Tokens issued before that
 * field existed have none, so they fall back to scanning the prefix — correct,
 * but one bcrypt compare per candidate. Re-issuing a legacy token moves it onto
 * the fast path.
 */
async function findCandidates(
  token: string,
  prefix: string,
): Promise<ApiTokenDoc[]> {
  const byLookup = await ApiToken.find({
    tokenLookup: ApiTokenUtils.lookup(token),
    isActive: true,
  });
  if (byLookup.length > 0) return byLookup;

  return ApiToken.find({
    tokenPrefix: prefix,
    tokenLookup: { $exists: false },
    isActive: true,
  });
}

/**
 * Teach this service to accept `ct_live_…` / `ct_test_…` tokens.
 *
 * Without it `currentUser` rejects every API token with "validator not
 * configured", so a headless client can reach one service and not the next.
 * Call it once at startup, before the server listens.
 */
export const enableApiTokenAuth = (): void => {
  encryptor.setApiTokenValidator(validateApiToken);
};

// Complete API token validation function
export const validateApiToken = async (token: string): Promise<UserPayload> => {
  const prefix = ApiTokenUtils.extractPrefix(token);
  if (!prefix) {
    throw new Error("Invalid API token format");
  }

  const candidates = await findCandidates(token, prefix);
  if (candidates.length === 0) {
    throw new Error("Invalid or revoked API token");
  }

  // Verify token against stored hashes
  let validToken: ApiTokenDoc | null = null;
  for (const apiToken of candidates) {
    const isValid = await ApiTokenUtils.verify(token, apiToken.tokenHash);
    if (isValid) {
      validToken = apiToken;
      break;
    }
  }

  if (!validToken) {
    throw new Error("Invalid API token");
  }

  // Check expiration
  if (validToken.expiresAt && new Date() > validToken.expiresAt) {
    throw new Error("API token has expired");
  }

  const user = await findTokenUser(
    validToken.userId as unknown as mongoose.Types.ObjectId,
  );
  if (!user || !user.isVerified) {
    throw new Error("User account is not active");
  }

  // Update last used timestamp (async)
  ApiToken.findByIdAndUpdate(validToken._id, {
    lastUsedAt: new Date(),
  })
    .exec()
    .catch(() => {});

  const organizationId = validToken.permissions.organizationId?.toString();

  // Return UserPayload format
  return {
    id: user._id.toString(),
    username: user.username,
    roles: validToken.permissions.roles,
    allowedTaskTypes: validToken.permissions.allowedTaskTypes,
    currentOrganizationId: organizationId,
    ownedOrganizationId: user.ownedOrganizationId?.toString(),
    rolesInCurrentOrganization: getUserRolesInOrg(user, organizationId),
    isVerified: user.isVerified,
    isCompleted: user.isCompleted,
    // Marks the request as machine-authenticated, so callers can tell a token
    // apart from a browser session without inspecting cookies.
    isApiToken: true,
    apiTokenId: validToken._id?.toString(),
  } as UserPayload;
};

// Helper function
function getUserRolesInOrg(user: TokenUser, organizationId?: string) {
  if (!organizationId) return undefined;
  return user.rolesInOrganization?.find(
    (org) => org.organizationId.toString() === organizationId,
  ) as UserPayload["rolesInCurrentOrganization"];
}

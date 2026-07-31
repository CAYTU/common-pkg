import { Request } from "express";
import asyncHandler from "express-async-handler";
import { ForbiddenErr } from "../../errors/forbidden";
import { UserRole } from "../../types/utils";

/**
 * Org-scoped RBAC: who the caller is in the organization they are acting in,
 * and what that lets them read and write. The counterpart of
 * `role-base-access.ts`, which answers from the platform role alone.
 */

/**
 * The roles that actually apply to the org the caller is acting in.
 *
 * Mirrors the web client's getEffectiveRoles so the UI and the API agree on who
 * someone is: a platform super admin switched into a customer's org where they
 * are an operator is an operator here.
 */
export const getEffectiveRoles = (req: Request): UserRole[] => {
  const user = req.currentUser;
  const platformRoles = (user?.roles ?? []) as UserRole[];
  const currentOrgId = user?.currentOrganizationId?.toString();
  const ownedOrgId = user?.ownedOrganizationId?.toString();
  const orgCtx = user?.rolesInCurrentOrganization;

  const orgRoles =
    orgCtx?.organizationId?.toString() === currentOrgId
      ? ((orgCtx?.roles ?? []) as UserRole[])
      : [];

  // Own org, or no org at all. Both sets apply: there is no other org to leak
  // into, and an owner whose platform role has drifted from their membership
  // must not be demoted inside the org they own.
  if (!currentOrgId || currentOrgId === ownedOrgId) {
    return [...new Set([...platformRoles, ...orgRoles])];
  }

  // Switched into someone else's org: only what that org granted. This is what
  // stops a platform super admin from acting as one while they are an operator.
  if (orgRoles.length) return orgRoles;

  // Not a member of the org being viewed: platform roles stand.
  return platformRoles;
};

/** True when the caller's effective roles include any of `wanted`. */
export const hasEffectiveRole = (req: Request, wanted: UserRole[]): boolean => {
  const roles = getEffectiveRoles(req);
  if (roles.includes(UserRole.All)) return true;
  return wanted.some((role) => roles.includes(role));
};

/** Admin or above in the org the caller is acting in. */
export const isOrgAdmin = (req: Request): boolean =>
  hasEffectiveRole(req, [UserRole.Admin, UserRole.SuperAdmin]);

/** Super admin acting platform-wide, not demoted by an org they switched into. */
export const isPlatformSuperAdmin = (req: Request): boolean =>
  hasEffectiveRole(req, [UserRole.SuperAdmin]);

export interface OrgScopeFields {
  /** Field holding the owning org. */
  orgField?: string;
  /**
   * Fields holding the orgs a record is shared with. Pass `[]` when the model
   * has none: mongoose strips an unknown path from a query, which would leave
   * an empty clause inside the `$or` and match everything.
   */
  sharedFields?: string[];
  /** Field marking a record visible platform-wide. */
  publicField?: string;
  /** Field holding the owning user, for a non-admin's own records. */
  ownerField?: string;
  /**
   * The record belongs to the organization rather than to whoever made it, so
   * every member sees the same set (zones, simulation jobs). Without this a
   * non-admin sees only their own.
   */
  orgWide?: boolean;
  /** Extra clauses that also count as the caller's own records. */
  extraOwnClauses?: any[];
  /** Query param a platform super admin uses to name orgs. */
  orgQueryParams?: string[];
  /**
   * Count only what the organization owns, dropping shared and public.
   * Lists and maps show shared and public records; counts, analytics and
   * utilisation must not, or another org's public device inflates this fleet.
   */
  ownedOnly?: boolean;
}

/**
 * The org scope for a list or analytics query.
 *
 * A platform super admin reads the platform, narrowed only by naming orgs.
 * Within an org, an admin sees the whole org plus what is shared with it and
 * what is public; a non-admin sees only their own records, plus shared and
 * public ones. Anyone without an org context falls back to their own records,
 * never to every org's.
 */
export const buildOrgScope = (
  req: Request,
  fields: OrgScopeFields = {},
): any => {
  const {
    orgField = "organizationId",
    sharedFields = ["sharedWith"],
    publicField = "public",
    ownerField,
    orgWide = false,
    extraOwnClauses = [],
    orgQueryParams = ["organizationIds", "organizationId"],
    ownedOnly = false,
  } = fields;

  const currentOrgId = req.currentUser?.currentOrganizationId;
  const userId = req.currentUser?.id;

  if (isPlatformSuperAdmin(req)) {
    const named = orgQueryParams
      .map((param) => req.query?.[param])
      .find((value) => !!value);

    if (named) {
      return { [orgField]: { $in: String(named).split(",") } };
    }

    // Platform-wide. A super admin's current org says where they act, not what
    // they may read, and they always have one, so keying this on its absence
    // left them looking at a single org's records. Naming an org narrows it.
    return {};
  }

  if (!currentOrgId) {
    // Nothing to scope to. Fall back to the caller's own records, and to
    // nothing at all when the model has no owner, never to every org's.
    return ownerField ? { [ownerField]: userId } : { _id: null };
  }

  // Counts and analytics: strictly what the org owns, never shared or public.
  if (ownedOnly) {
    return { [orgField]: currentOrgId };
  }

  const visibleToOthers = [
    ...sharedFields.map((field) => ({ [field]: currentOrgId })),
    { [publicField]: true },
  ];

  if (orgWide || isOrgAdmin(req)) {
    return { $or: [{ [orgField]: currentOrgId }, ...visibleToOthers] };
  }

  const ownClauses = ownerField
    ? [{ $and: [{ [ownerField]: userId }, { [orgField]: currentOrgId }] }]
    : [];

  return { $or: [...ownClauses, ...extraOwnClauses, ...visibleToOthers] };
};

/**
 * Merges an org scope into a query without clobbering an existing `$or`
 * (a search term, typically): both have to hold, so they become an `$and`.
 */
export const applyOrgScope = (query: any, scope: any): any => {
  if (!scope || Object.keys(scope).length === 0) return query;

  const { $or: scopeOr, ...rest } = scope;
  const merged = { ...query, ...rest };

  if (!scopeOr) return merged;

  if (merged.$or) {
    merged.$and = [
      ...(merged.$and ?? []),
      { $or: merged.$or },
      { $or: scopeOr },
    ];
    delete merged.$or;
    return merged;
  }

  merged.$or = scopeOr;
  return merged;
};

/** Builds the scope for `req` and merges it into `query` in one step. */
export const withOrgScope = (
  req: Request,
  query: any = {},
  fields: OrgScopeFields = {},
): any => applyOrgScope(query, buildOrgScope(req, fields));

const gate = (allowed: UserRole[]) =>
  asyncHandler(async (req: Request, _res, next) => {
    if (hasEffectiveRole(req, allowed)) return next();
    throw new ForbiddenErr("You are not allowed to perform this operation.");
  });

/**
 * Same shape as `RbaUserACL`, resolved against the caller's role in the org
 * they are acting in rather than their platform role. Permission gates treat
 * admin as holding every permission, which is what the web client assumes.
 */
export const OrgACL = {
  canCreate: gate([
    UserRole.Create,
    UserRole.Admin,
    UserRole.SuperAdmin,
    UserRole.All,
  ]),
  canEdit: gate([
    UserRole.Update,
    UserRole.Admin,
    UserRole.SuperAdmin,
    UserRole.All,
  ]),
  canDelete: gate([
    UserRole.Delete,
    UserRole.Admin,
    UserRole.SuperAdmin,
    UserRole.All,
  ]),
  canReadOnly: gate([
    UserRole.ReadOnly,
    UserRole.Customer,
    UserRole.Operator,
    UserRole.Developer,
    UserRole.Robot,
    UserRole.Invited,
    UserRole.Admin,
    UserRole.SuperAdmin,
    UserRole.All,
  ]),
  isCustomer: gate([
    UserRole.Customer,
    UserRole.Operator,
    UserRole.Developer,
    UserRole.Admin,
    UserRole.SuperAdmin,
  ]),
  isOperator: gate([UserRole.Operator, UserRole.Admin, UserRole.SuperAdmin]),
  isAdmin: gate([UserRole.Admin, UserRole.SuperAdmin]),
  isSuperAdmin: gate([UserRole.SuperAdmin]),
};

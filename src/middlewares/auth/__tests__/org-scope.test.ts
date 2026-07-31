import { Request } from "express";
import { UserRole } from "../../../types/utils";
import {
  applyOrgScope,
  buildOrgScope,
  getEffectiveRoles,
  isOrgAdmin,
  isPlatformSuperAdmin,
  withOrgScope,
} from "../org-scope";

const ORG = "org-1";
const OTHER_ORG = "org-2";
const USER = "user-1";

const req = (currentUser: any, query: any = {}) =>
  ({ currentUser, query }) as unknown as Request;

/** Super admin acting platform-wide. */
const superAdmin = (query: any = {}) =>
  req({ id: USER, roles: [UserRole.SuperAdmin] }, query);

/** Super admin switched into an org that made them an operator. */
const superAdminAsOperator = (query: any = {}) =>
  req(
    {
      id: USER,
      roles: [UserRole.SuperAdmin],
      currentOrganizationId: ORG,
      rolesInCurrentOrganization: {
        organizationId: ORG,
        roles: [UserRole.Operator],
      },
    },
    query,
  );

const orgAdmin = () =>
  req({
    id: USER,
    roles: [UserRole.Customer],
    currentOrganizationId: ORG,
    rolesInCurrentOrganization: {
      organizationId: ORG,
      roles: [UserRole.Admin],
    },
  });

const orgMember = () =>
  req({
    id: USER,
    roles: [UserRole.Customer],
    currentOrganizationId: ORG,
    rolesInCurrentOrganization: {
      organizationId: ORG,
      roles: [UserRole.Operator],
    },
  });

describe("getEffectiveRoles", () => {
  it("takes both role sets in one's own organization", () => {
    // Nothing to leak into, and an owner whose platform role drifted from
    // their membership must keep the org they own.
    const owner = req({
      roles: [UserRole.Customer],
      currentOrganizationId: ORG,
      ownedOrganizationId: ORG,
      rolesInCurrentOrganization: {
        organizationId: ORG,
        roles: [UserRole.Admin],
      },
    });

    expect(getEffectiveRoles(owner)).toEqual([
      UserRole.Customer,
      UserRole.Admin,
    ]);
    expect(isOrgAdmin(owner)).toBe(true);
  });

  it("uses the org roles once switched into another organization", () => {
    expect(getEffectiveRoles(superAdminAsOperator())).toEqual([
      UserRole.Operator,
    ]);
  });

  it("keeps the platform roles in an organization one is not a member of", () => {
    const visiting = req({
      roles: [UserRole.SuperAdmin],
      currentOrganizationId: OTHER_ORG,
      rolesInCurrentOrganization: {
        organizationId: ORG,
        roles: [UserRole.Operator],
      },
    });

    expect(getEffectiveRoles(visiting)).toEqual([UserRole.SuperAdmin]);
  });
});

describe("role checks", () => {
  it("does not treat a platform super admin acting as an operator as admin", () => {
    expect(isOrgAdmin(superAdminAsOperator())).toBe(false);
    expect(isPlatformSuperAdmin(superAdminAsOperator())).toBe(false);
  });

  it("still recognises a super admin acting platform-wide", () => {
    expect(isPlatformSuperAdmin(superAdmin())).toBe(true);
    expect(isOrgAdmin(superAdmin())).toBe(true);
  });

  it("recognises an admin of the current org", () => {
    expect(isOrgAdmin(orgAdmin())).toBe(true);
    expect(isPlatformSuperAdmin(orgAdmin())).toBe(false);
  });
});

describe("buildOrgScope", () => {
  it("does not filter for a super admin with no org context", () => {
    expect(buildOrgScope(superAdmin())).toEqual({});
  });

  it("reads the platform for a super admin connected to an org", () => {
    // Their current org says where they act, not what they may read. Keying
    // this on having no org left them looking at a single org's records.
    const connected = req({
      id: USER,
      roles: [UserRole.SuperAdmin],
      currentOrganizationId: ORG,
      ownedOrganizationId: ORG,
      rolesInCurrentOrganization: {
        organizationId: ORG,
        roles: [UserRole.Customer, UserRole.All],
      },
    });

    expect(buildOrgScope(connected)).toEqual({});
  });

  it("filters by the orgs a super admin names", () => {
    expect(
      buildOrgScope(superAdmin({ organizationIds: `${ORG},${OTHER_ORG}` })),
    ).toEqual({ organizationId: { $in: [ORG, OTHER_ORG] } });
  });

  it("scopes a super admin acting as an operator like an operator", () => {
    expect(
      buildOrgScope(superAdminAsOperator(), { ownerField: "owner" }),
    ).toEqual({
      $or: [
        { $and: [{ owner: USER }, { organizationId: ORG }] },
        { sharedWith: ORG },
        { public: true },
      ],
    });
  });

  it("gives an admin the whole org plus shared and public", () => {
    expect(buildOrgScope(orgAdmin())).toEqual({
      $or: [{ organizationId: ORG }, { sharedWith: ORG }, { public: true }],
    });
  });

  it("gives a member their own records, not the org's", () => {
    expect(buildOrgScope(orgMember(), { ownerField: "owner" })).toEqual({
      $or: [
        { $and: [{ owner: USER }, { organizationId: ORG }] },
        { sharedWith: ORG },
        { public: true },
      ],
    });
  });

  it("counts only what the org owns when ownedOnly is set", () => {
    // Analytics must not fold in a shared or public device from another org.
    expect(buildOrgScope(orgAdmin(), { ownedOnly: true })).toEqual({
      organizationId: ORG,
    });
    expect(buildOrgScope(orgMember(), { ownedOnly: true })).toEqual({
      organizationId: ORG,
    });
  });

  it("still lets a super admin's owned scope read the platform", () => {
    // Their fleet is the platform, so ownedOnly does not narrow them.
    expect(buildOrgScope(superAdmin(), { ownedOnly: true })).toEqual({});
  });

  it("gives every member the org's records when they are org-wide", () => {
    expect(buildOrgScope(orgMember(), { orgWide: true })).toEqual({
      $or: [{ organizationId: ORG }, { sharedWith: ORG }, { public: true }],
    });
  });

  it("matches nothing when a non-super-admin has no org context", () => {
    expect(
      buildOrgScope(req({ id: USER, roles: [UserRole.Customer] })),
    ).toEqual({ _id: null });
  });

  it("falls back to one's own records with no org context", () => {
    expect(
      buildOrgScope(req({ id: USER, roles: [UserRole.Operator] }), {
        ownerField: "user",
      }),
    ).toEqual({ user: USER });
  });

  it("omits the shared clause when the model has no such field", () => {
    expect(buildOrgScope(orgAdmin(), { sharedFields: [] })).toEqual({
      $or: [{ organizationId: ORG }, { public: true }],
    });
  });
});

describe("applyOrgScope", () => {
  it("keeps a search $or and the scope $or as separate conditions", () => {
    const merged = applyOrgScope(
      { $or: [{ name: /a/ }, { description: /a/ }] },
      { $or: [{ organizationId: ORG }] },
    );

    expect(merged.$or).toBeUndefined();
    expect(merged.$and).toEqual([
      { $or: [{ name: /a/ }, { description: /a/ }] },
      { $or: [{ organizationId: ORG }] },
    ]);
  });

  it("lets the scope override a filter of the same name", () => {
    expect(applyOrgScope({ _id: "wanted" }, { _id: null })).toEqual({
      _id: null,
    });
  });

  it("leaves the query alone when the scope is empty", () => {
    expect(withOrgScope(superAdmin(), { state: "running" })).toEqual({
      state: "running",
    });
  });
});

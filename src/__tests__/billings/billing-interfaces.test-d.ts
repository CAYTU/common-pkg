import {
  PlanInterface,
  PlanFeature,
  PlanSubcategoryDetails,
  UsageInterface,
} from "../../billings/models";
import { Types } from "mongoose";
import {
  PlanType,
  PlanSubcategory,
  UnitOfMeasurement,
  BillingServices,
} from "../../types/utils";
import { expectTypeOf } from "vitest";
import { UsageStatus, UsageType } from "../../billings/enums";

// PlanInterface tests
const plan: PlanInterface = {
  title: "Premium Plan",
  type: PlanType.Professional,
  subcategories: [
    {
      type: PlanSubcategory.IoT,
      features: [
        new Types.ObjectId(),
        new Types.ObjectId(),
        new Types.ObjectId(),
      ],
    },
    {
      type: PlanSubcategory.Robot,
      features: [
        new Types.ObjectId(),
        new Types.ObjectId(),
        new Types.ObjectId(),
      ],
    },
  ],
  isBasePlan: false,
};

expectTypeOf(plan.title).toEqualTypeOf<string>();
expectTypeOf(plan.type).toEqualTypeOf<PlanType>();
expectTypeOf(plan.features).toEqualTypeOf<Types.ObjectId[] | undefined>();
expectTypeOf(plan.subcategories).toEqualTypeOf<
  PlanSubcategoryDetails[] | undefined
>();
expectTypeOf(plan.isBasePlan).toEqualTypeOf<boolean>();

// PlanFeature tests
const planFeature_one: PlanFeature = {
  stripeProductId: "prod_12345",
  service: BillingServices.Device,
  displayName: "Devices",
  unitOfMeasurement: UnitOfMeasurement.Device,
  costPerUnit: 0.05,
  freeQuota: 1,
  isBaseFeature: false,
};

expectTypeOf(planFeature_one.stripeProductId).toEqualTypeOf<
  string | undefined
>();
expectTypeOf(planFeature_one.costPerUnit).toEqualTypeOf<number>();
expectTypeOf(planFeature_one.freeQuota).toEqualTypeOf<number | undefined>();
expectTypeOf(planFeature_one.isBaseFeature).toEqualTypeOf<
  boolean | undefined
>();
expectTypeOf(planFeature_one.service).toEqualTypeOf<BillingServices>();

const planFeature_two: PlanFeature = {
  service: BillingServices.Avatar,
  displayName: "Avatar",
  unitOfMeasurement: UnitOfMeasurement.Hour,
  costPerUnit: 3,
  isBaseFeature: false,
};

expectTypeOf(planFeature_two.costPerUnit).toEqualTypeOf<number>();
expectTypeOf(planFeature_two.freeQuota).toEqualTypeOf<number | undefined>();
expectTypeOf(planFeature_one?.isBaseFeature).toEqualTypeOf<
  boolean | undefined
>();
expectTypeOf(planFeature_two.service).toEqualTypeOf<BillingServices>();

// UsageInterface tests
const usage: UsageInterface = {
  organizationId: new Types.ObjectId(),
  subscriptionId: new Types.ObjectId(),
  service: BillingServices.Avatar,
  creditConsumed: 10,
  serviceRefId: new Types.ObjectId()?.toString(),
  creditRemaining: 90,
  userId: new Types.ObjectId(),
  totalCost: 100,
  duration: 0,
  usageType: UsageType.Recurring,
  status: UsageStatus.Waiting,
  isBilled: false,
};

expectTypeOf(usage.organizationId).toEqualTypeOf<Types.ObjectId>();
expectTypeOf(usage.subscriptionId).toEqualTypeOf<Types.ObjectId>();
expectTypeOf(usage.service).toEqualTypeOf<BillingServices | undefined>();
expectTypeOf(usage.creditConsumed).toEqualTypeOf<number>();
expectTypeOf(usage.creditRemaining).toEqualTypeOf<number | undefined>();
expectTypeOf(usage.totalCost).toEqualTypeOf<number>();
expectTypeOf(usage.status).toEqualTypeOf<UsageStatus>();

describe("Billing Interfaces", () => {
  describe("PlanInterface", () => {
    it("should create a valid plan object", () => {
      const plan: PlanInterface = {
        title: "Enterprise Plan",
        type: PlanType.Enterprise,
        features: [
          new Types.ObjectId(),
          new Types.ObjectId(),
          new Types.ObjectId(),
        ],
        isBasePlan: true,
      };

      expect(plan).toHaveProperty("title");
      expect(plan).toHaveProperty("type");
      expect(plan).toHaveProperty("features");
      expect(plan).toHaveProperty("isBasePlan");
    });
  });

  describe("UsageInterface", () => {
    it("should create a valid usage object", () => {
      const usage: UsageInterface = {
        organizationId: new Types.ObjectId(),
        subscriptionId: new Types.ObjectId(),
        service: BillingServices.Avatar,
        creditConsumed: 5,
        creditRemaining: 45,
        userId: new Types.ObjectId(),
        serviceRefId: new Types.ObjectId()?.toString(),
        totalCost: 50,
        duration: 0,
        usageType: UsageType.Recurring,
        status: UsageStatus.Billed,
        isBilled: false,
      };

      expect(usage).toHaveProperty("organizationId");
      expect(usage).toHaveProperty("subscriptionId");
      expect(usage).toHaveProperty("service");
      expect(usage).toHaveProperty("creditConsumed");
      expect(usage).toHaveProperty("creditRemaining");
      expect(usage).toHaveProperty("userId");
      expect(usage).toHaveProperty("serviceRefId");
      expect(usage).toHaveProperty("totalCost");
      expect(usage).toHaveProperty("duration");
      expect(usage).toHaveProperty("status");
    });
  });
});

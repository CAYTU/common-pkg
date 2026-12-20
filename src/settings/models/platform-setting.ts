/**
 * A stored override for one registry key.
 *
 * One document per key rather than a single settings blob: two admins editing
 * different sections cannot clobber each other, an audit diff is naturally
 * scoped to the thing that changed, and a key retired from the registry can be
 * pruned without rewriting everything else.
 *
 * The absence of a document is meaningful. It means "use the registry
 * default". Resetting a setting deletes the document rather than writing the
 * default into it, so a later change to the default is picked up.
 *
 * Every service shares the `global` database, so this model lives in the shared
 * package and each service reads the same collection through the same schema.
 * There is exactly one writer: the platform settings API in organizations.
 */

import mongoose, { Document, Model } from "mongoose";

export interface PlatformSettingInterface {
  key: string;
  value: unknown;
  /** The super-admin who last wrote it. Absent for migration-driven writes. */
  updatedBy?: string;
}

export interface PlatformSettingDoc extends Document, PlatformSettingInterface {
  createdAt: Date;
  updatedAt: Date;
}

const platformSettingSchema = new mongoose.Schema<PlatformSettingDoc>(
  {
    key: { type: String, required: true, unique: true, index: true },
    // Mixed on purpose: the registry, not Mongoose, is the type authority here,
    // and it validates on both the write and the read path.
    value: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedBy: { type: String },
  },
  {
    collection: "platformsettings",
    timestamps: true,
    toJSON: {
      transform(_, ret: Record<string, unknown>) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
      },
    },
  },
);

/**
 * Reuse an already-registered model. Several services import this module and a
 * second registration under the same name throws OverwriteModelError.
 */
export const PlatformSetting: Model<PlatformSettingDoc> =
  (mongoose.models.PlatformSetting as Model<PlatformSettingDoc>) ??
  mongoose.model<PlatformSettingDoc>("PlatformSetting", platformSettingSchema);

export default PlatformSetting;

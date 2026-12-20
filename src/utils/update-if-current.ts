import { Schema } from "mongoose";

/**
 * Optimistic concurrency on the schema's version key: every save is conditioned
 * on the version that was read and increments it, including saves that change
 * nothing, so published event versions advance on each save.
 */
export function updateIfCurrentPlugin(schema: Schema): void {
  const versionKey = schema.get("versionKey");
  if (!versionKey) {
    throw new Error("updateIfCurrentPlugin requires a schema version key");
  }

  schema.pre("save", function () {
    this.$where = { ...this.$where, [versionKey]: this.get(versionKey) };
    this.increment();
  });
}

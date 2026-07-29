/**
 * Move audit-log expiry from `createdAt` to a per-document `expiresAt`.
 *
 * The old index expired every record 90 days after creation, which is right for
 * login noise and disqualifying for configuration history. This drops it, adds
 * an `expiresAt` TTL, and backfills the field on existing records so their
 * retention is unchanged: they still expire 90 days after they were written,
 * just driven by a stored date instead of an index-wide rule.
 *
 * Index changes are not schema edits: Mongoose creates a missing index but never
 * removes one it no longer declares, so without this the old `createdAt` TTL
 * would keep deleting settings history.
 */

import mongoose from "mongoose";
import { MigrationResult } from "../../migrations/types";
import AuditLog from "../models/audit-log";

const LEGACY_TTL_DAYS = 90;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** TTL indexes on createdAt, whatever Mongo happened to name them. */
async function findLegacyTtlIndexes() {
  const indexes = (await AuditLog.collection.indexes()) as Array<{
    name: string;
    key: Record<string, number>;
    expireAfterSeconds?: number;
  }>;

  return indexes.filter(
    (index) =>
      index.expireAfterSeconds !== undefined &&
      Object.keys(index.key).length === 1 &&
      index.key.createdAt !== undefined,
  );
}

export async function dryRunAuditLogPerDocTtl(): Promise<MigrationResult> {
  const legacy = await findLegacyTtlIndexes();
  const missingExpiry = await AuditLog.countDocuments({
    expiresAt: { $exists: false },
  }).exec();

  return {
    legacyTtlIndexesToDrop: legacy.map((index) => index.name),
    documentsToBackfill: missingExpiry,
    note: `Existing records keep their ${LEGACY_TTL_DAYS}-day retention. Records written after this runs set their own expiry, and configuration changes set none.`,
  };
}

export async function auditLogPerDocTtl(): Promise<MigrationResult> {
  const legacy = await findLegacyTtlIndexes();

  for (const index of legacy) {
    await AuditLog.collection.dropIndex(index.name);
  }

  await AuditLog.collection.createIndex(
    { expiresAt: 1 },
    { expireAfterSeconds: 0 },
  );

  // Backfill before the new index can act on it: a record with no expiresAt is
  // kept forever, and a login event from last year is not history worth keeping.
  const backfill = await AuditLog.collection.updateMany(
    { expiresAt: { $exists: false } },
    [
      {
        $set: {
          expiresAt: {
            $add: ["$createdAt", LEGACY_TTL_DAYS * MS_PER_DAY],
          },
        },
      },
    ],
  );

  return {
    droppedIndexes: legacy.map((index) => index.name),
    createdIndex: "expiresAt_1",
    backfilled: backfill.modifiedCount,
    database: mongoose.connection.name,
  };
}

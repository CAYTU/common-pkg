/**
 * The platform settings store: a warm, in-process cache with a synchronous
 * reader.
 *
 * Synchronous is a requirement, not a convenience. The call sites being
 * migrated are Mongoose schema defaults, express-validator chains and rate
 * limiter options, none of which can await. So the store loads once at boot,
 * refreshes in the background, and `get` never blocks.
 *
 * Freshness has two mechanisms, and it needs both. A `settings:updated` NATS
 * event propagates a change in roughly the time it takes to publish it. A
 * staleness check on read is the backstop, so a service that was restarting
 * when the event went out, or whose consumer fell behind, still converges
 * within one refresh window instead of serving a stale value until it is
 * redeployed.
 *
 * Reads before the first load return registry defaults, which is exactly the
 * behaviour the hardcoded constants had. A store that has never loaded is
 * degraded, not broken.
 */

import {
  SETTINGS_REGISTRY,
  SettingKey,
  SettingValue,
  SettingsSnapshot,
  defaultSettings,
  getSettingDefinition,
  isSettingKey,
  listClientVisibleDefinitions,
} from "./registry";
import { PlatformSetting } from "./models/platform-setting";
import { validateSettingValue } from "./validate";

/** How long a loaded snapshot is trusted before a background refresh. */
const DEFAULT_TTL_MS = 60_000;

type ChangeListener = (snapshot: SettingsSnapshot) => void;

export class PlatformSettingsStore {
  private overrides = new Map<string, unknown>();
  private loadedAt = 0;
  private inFlight: Promise<void> | null = null;
  private listeners = new Set<ChangeListener>();
  private warnedUnloaded = false;

  constructor(private ttlMs: number = DEFAULT_TTL_MS) {}

  /**
   * Read every stored override into the cache.
   *
   * Call once at boot, after the Mongoose connection is open. Safe to call
   * again; concurrent calls share one query.
   */
  async load(): Promise<void> {
    if (this.inFlight) return this.inFlight;

    this.inFlight = (async () => {
      const docs = await PlatformSetting.find().lean().exec();
      const next = new Map<string, unknown>();

      for (const doc of docs) {
        const definition = getSettingDefinition(doc.key);
        // A key retired from the registry, or a value that no longer passes a
        // tightened definition, is ignored rather than served. The default is
        // always a safe value; a stale stored one is not.
        if (!definition) continue;
        const result = validateSettingValue(definition, doc.value);
        if (!result.valid) continue;
        next.set(doc.key, result.value);
      }

      this.overrides = next;
      this.loadedAt = Date.now();
    })().finally(() => {
      this.inFlight = null;
    });

    return this.inFlight;
  }

  /** Drop the cache and reload now. Called by the settings:updated listener. */
  async refresh(): Promise<void> {
    this.loadedAt = 0;
    await this.load();
    const snapshot = this.snapshot();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // A misbehaving listener must not stop the others from refreshing.
      }
    }
  }

  /**
   * The current value for a key: the stored override if there is one, the
   * registry default otherwise.
   *
   * `??`, never `||`, because a stored `0` or `false` is a value an admin chose,
   * and the whole point of this store is that it is honoured.
   */
  get<K extends SettingKey>(key: K): SettingValue<K> {
    this.refreshIfStale();
    const stored = this.overrides.get(key);
    return (stored ?? SETTINGS_REGISTRY[key].default) as SettingValue<K>;
  }

  /** Every key, resolved. Used by the admin API and the frontend bootstrap. */
  snapshot(): SettingsSnapshot {
    this.refreshIfStale();
    const snapshot = defaultSettings() as Record<string, unknown>;
    for (const [key, value] of this.overrides) snapshot[key] = value;
    return snapshot as SettingsSnapshot;
  }

  /**
   * Only the keys marked `clientVisible`, resolved. What the public settings
   * endpoint serves: the frontend needs the credit rate and the map centre and
   * has no business knowing the lockout threshold.
   */
  clientSnapshot(): Record<string, unknown> {
    const all = this.snapshot() as Record<string, unknown>;
    return listClientVisibleDefinitions().reduce<Record<string, unknown>>(
      (acc, definition) => {
        acc[definition.key] = all[definition.key];
        return acc;
      },
      {},
    );
  }

  /** True when a key has an admin-set value rather than the registry default. */
  isOverridden(key: string): boolean {
    return this.overrides.has(key);
  }

  /** True once a load has completed. Health checks and tests use it. */
  get isLoaded(): boolean {
    return this.loadedAt > 0;
  }

  /**
   * Subscribe to changes. For consumers that cannot re-read on every use and
   * have to rebuild something instead, such as the auth rate limiters.
   */
  onChange(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Test seam. Sets the cache directly, without touching the database. */
  setForTesting(values: Partial<Record<SettingKey, unknown>>): void {
    for (const [key, value] of Object.entries(values)) {
      if (isSettingKey(key)) this.overrides.set(key, value);
    }
    this.loadedAt = Date.now();
  }

  /** Test seam. Drops every override and marks the store unloaded. */
  resetForTesting(): void {
    this.overrides.clear();
    this.loadedAt = 0;
    this.listeners.clear();
    this.warnedUnloaded = false;
  }

  /**
   * Kick off a background reload when the snapshot has aged out. Never awaited:
   * the caller gets the current value now and the next caller gets the fresh one.
   */
  private refreshIfStale(): void {
    if (this.loadedAt === 0) {
      // Tests read defaults deliberately and there is nothing to warn about.
      if (!this.warnedUnloaded && process.env.NODE_ENV !== "test") {
        this.warnedUnloaded = true;
        console.warn(
          "[platform-settings] read before load, serving registry defaults. " +
            "Call platformSettings.load() after connecting to Mongo.",
        );
      }
      return;
    }
    if (Date.now() - this.loadedAt < this.ttlMs) return;
    // Move the stamp first so a slow query does not queue a reload per read.
    this.loadedAt = Date.now();
    this.load().catch(() => {
      // Keep serving the last good snapshot; the next read tries again.
    });
  }
}

/** The process-wide store. One per service. */
export const platformSettings = new PlatformSettingsStore();

/**
 * Read a platform setting. The function almost every consumer wants.
 *
 *   const ttl = getSetting("auth.accessTokenTtlMinutes");
 */
export const getSetting = <K extends SettingKey>(key: K): SettingValue<K> =>
  platformSettings.get(key);

/** Load the store at boot. Resolves even when the query fails, so a settings
 *  outage degrades to registry defaults instead of blocking startup. */
export const loadPlatformSettings = async (): Promise<void> => {
  try {
    await platformSettings.load();
  } catch (err) {
    console.error("[platform-settings] initial load failed:", err);
  }
};

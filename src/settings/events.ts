/**
 * Change propagation for platform settings.
 *
 * The event carries which keys changed, not the values. Every service reads the
 * same collection, so a listener's job is only to say "your snapshot is stale",
 * and a payload with values in it would just be a second copy of the truth that
 * could disagree with the first.
 */

import { NatsConnection } from "nats";
import { Listener, Message } from "../nats-events/listener";
import { Publisher } from "../nats-events/publisher";
import { Subjects } from "../nats-events/subjects";
import { platformSettings } from "./store";

export interface SettingsUpdatedEvent {
  subject: Subjects.SettingsUpdated;
  data: {
    /** Registry keys whose stored value changed. */
    keys: string[];
    /** Super-admin who made the change. Absent for migration-driven writes. */
    updatedBy?: string;
    updatedAt: string;
  };
}

export class SettingsUpdatedPublisher extends Publisher<SettingsUpdatedEvent> {
  readonly subject = Subjects.SettingsUpdated;
}

/**
 * Refreshes this process's settings cache when a change is announced.
 *
 * Every service uses its own queue group so each one gets its own copy. This
 * is a broadcast, not work to be shared out. A service running more than one
 * replica would see only one of them refresh from the event; the store's own
 * staleness check is what covers the rest (see ADR 0004, one replica per
 * service).
 */
export class SettingsUpdatedListener extends Listener<SettingsUpdatedEvent> {
  readonly subject = Subjects.SettingsUpdated;

  constructor(
    nc: NatsConnection,
    readonly queueGroupName: string,
  ) {
    super(nc);
  }

  async onMessage(
    data: SettingsUpdatedEvent["data"],
    msg: Message,
  ): Promise<void> {
    await platformSettings.refresh();
    console.log(
      `[platform-settings] refreshed after change to: ${data.keys.join(", ")}`,
    );
    msg.ack();
  }
}

/**
 * Wire a service up to settings changes. One line at boot:
 *
 *   await watchPlatformSettings(nats.client, "avatars-srv");
 */
export const watchPlatformSettings = async (
  nc: NatsConnection,
  queueGroupName: string,
): Promise<void> => {
  await new SettingsUpdatedListener(nc, queueGroupName).listen();
};

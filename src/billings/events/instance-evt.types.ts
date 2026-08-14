import { Subjects } from "../../nats-events/subjects";

/**
 * A deployment has created the administrator the platform asked for, and minted
 * a single-use link for them to set their own password.
 *
 * The link is carried rather than a credential on purpose: it expires, it dies
 * on first use, and it points at the deployment's own domain, so nothing
 * reusable ever sits in an inbox.
 */
export interface InstanceAdminInvitedEvent {
  subject: Subjects.InstanceAdminInvited;
  data: {
    instanceId: string;
    organizationId: string;
    instanceName?: string;
    subdomain?: string;
    adminEmail: string;
    adminName?: string;
    /** Absent when the deployment could not work out its own public URL. */
    claimUrl?: string;
  };
}

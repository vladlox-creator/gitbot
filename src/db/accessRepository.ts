import type { DatabaseSync } from 'node:sqlite';

export interface AllowedUser {
  userId: string;
  username: string;
  approvedBy: string;
  approvedAt: string;
}

export interface AccessRequest {
  userId: string;
  username: string;
  requestedAt: string;
}

export const REQUEST_EXPIRY_MS = 7 * 86_400_000;

/** The whitelist of non-admin members and their pending access requests. */
export class AccessRepository {
  readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  isAllowed(userId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM allowed_users WHERE user_id = ?').get(userId);
  }

  /** Adds (or re-adds) a member to the whitelist and clears their pending request. */
  allow(userId: string, username: string, approvedBy: string) {
    this.db
      .prepare(`INSERT INTO allowed_users (user_id, username, approved_by, approved_at) VALUES (?, ?, ?, ?)
                ON CONFLICT (user_id) DO UPDATE SET username = excluded.username, approved_by = excluded.approved_by,
                  approved_at = excluded.approved_at`)
      .run(userId, username, approvedBy, new Date().toISOString());
    this.removeRequest(userId);
  }

  /** Returns false if the member wasn't on the whitelist. */
  revoke(userId: string): boolean {
    return this.db.prepare('DELETE FROM allowed_users WHERE user_id = ?').run(userId).changes > 0;
  }

  allowed(): AllowedUser[] {
    return this.db
      .prepare(`SELECT user_id AS userId, username, approved_by AS approvedBy, approved_at AS approvedAt
                FROM allowed_users ORDER BY approved_at`)
      .all() as unknown as AllowedUser[];
  }

  /**
   * Returns false when this member already has a request waiting. A request nobody answered within
   * REQUEST_EXPIRY_MS (e.g. its message was deleted) no longer counts, so the member can ask again.
   */
  addRequest(userId: string, username: string, now = Date.now()): boolean {
    this.db
      .prepare('DELETE FROM access_requests WHERE user_id = ? AND requested_at < ?')
      .run(userId, new Date(now - REQUEST_EXPIRY_MS).toISOString());
    return this.db
      .prepare('INSERT OR IGNORE INTO access_requests (user_id, username, requested_at) VALUES (?, ?, ?)')
      .run(userId, username, new Date(now).toISOString()).changes > 0;
  }

  request(userId: string): AccessRequest | null {
    return (this.db
      .prepare('SELECT user_id AS userId, username, requested_at AS requestedAt FROM access_requests WHERE user_id = ?')
      .get(userId) as unknown as AccessRequest | undefined) ?? null;
  }

  /** Returns false if there was no pending request (e.g. another admin already handled it). */
  removeRequest(userId: string): boolean {
    return this.db.prepare('DELETE FROM access_requests WHERE user_id = ?').run(userId).changes > 0;
  }

  requests(): AccessRequest[] {
    return this.db
      .prepare('SELECT user_id AS userId, username, requested_at AS requestedAt FROM access_requests ORDER BY requested_at')
      .all() as unknown as AccessRequest[];
  }
}

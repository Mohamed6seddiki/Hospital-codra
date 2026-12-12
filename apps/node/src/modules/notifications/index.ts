/**
 * Notifications & Workflow State Machine (Phase 7.6).
 */
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { type Actor } from '../../core/authorize.js';

export type WorkflowState = 'created' | 'accepted' | 'in_progress' | 'completed' | 'rejected';

const ALLOWED_TRANSITIONS: Record<WorkflowState, readonly WorkflowState[]> = {
  created: ['accepted', 'in_progress', 'rejected'],
  accepted: ['in_progress', 'completed', 'rejected'],
  in_progress: ['completed', 'rejected'],
  completed: [],
  rejected: [],
};

export function createNotification(
  db: Database.Database,
  params: {
    userId: string;
    category: string;
    title: string;
    body: string;
    referenceId?: string;
  },
) {
  const notificationId = `notif-${randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO notifications (notification_id, user_id, category, title, body, reference_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(notificationId, params.userId, params.category, params.title, params.body, params.referenceId ?? null, now);
  return { notification_id: notificationId, created_at: now };
}

export function listNotifications(db: Database.Database, actor: Actor, unreadOnly = false) {
  const sql = unreadOnly
    ? `SELECT * FROM notifications WHERE user_id = ? AND read_at IS NULL ORDER BY created_at DESC`
    : `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC`;
  return db.prepare(sql).all(actor.userId);
}

export function acknowledgeNotification(db: Database.Database, actor: Actor, notificationId: string) {
  const now = new Date().toISOString();
  const res = db
    .prepare(`UPDATE notifications SET read_at = ? WHERE notification_id = ? AND user_id = ?`)
    .run(now, notificationId, actor.userId);
  if (res.changes === 0) {
    throw new Error(`Notification not found: ${notificationId}`);
  }
  return { notification_id: notificationId, read_at: now };
}

export function transitionWorkflowState(
  db: Database.Database,
  entityType: string,
  entityId: string,
  nextState: WorkflowState,
  actorId: string,
) {
  const now = new Date().toISOString();
  const existing = db
    .prepare(`SELECT workflow_id, current_state, history_json FROM workflow_states WHERE entity_type = ? AND entity_id = ?`)
    .get(entityType, entityId) as { workflow_id: string; current_state: WorkflowState; history_json: string } | undefined;

  if (!existing) {
    const workflowId = `wf-${randomUUID()}`;
    const history = [{ state: nextState, by: actorId, at: now }];
    db.prepare(
      `INSERT INTO workflow_states (workflow_id, entity_type, entity_id, current_state, history_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(workflowId, entityType, entityId, nextState, JSON.stringify(history), now);
    return { workflow_id: workflowId, current_state: nextState, history };
  }

  const allowed = ALLOWED_TRANSITIONS[existing.current_state];
  if (!allowed.includes(nextState)) {
    throw new Error(`Invalid workflow transition from '${existing.current_state}' to '${nextState}'`);
  }

  const history = JSON.parse(existing.history_json) as Array<{ state: WorkflowState; by: string; at: string }>;
  history.push({ state: nextState, by: actorId, at: now });
  db.prepare(`UPDATE workflow_states SET current_state = ?, history_json = ?, updated_at = ? WHERE workflow_id = ?`).run(
    nextState,
    JSON.stringify(history),
    now,
    existing.workflow_id,
  );
  return { workflow_id: existing.workflow_id, current_state: nextState, history };
}

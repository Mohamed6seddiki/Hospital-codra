/**
 * Durable event bus (ADR-001). Events are persisted to `event_queue` and
 * processed by a worker with:
 *  - idempotency (idempotency_key UNIQUE; handler runs once)
 *  - per-module error boundaries (a failing handler never crashes the process)
 *  - exponential backoff retries
 *  - crash recovery (PROCESSING -> PENDING on boot)
 */
import type Database from 'better-sqlite3';
import { ulid } from 'ulid';

export type EventHandler = (payload: unknown) => void | Promise<void>;

/** Thrown by a handler whose dependency is unavailable: retried without counting. */
export class RetryLater extends Error {}

export interface EventBusOptions {
  /** Max attempts before an event is moved to DEAD_LETTER. Default 5. */
  maxAttempts?: number;
  /** Base backoff in ms. Default 1000. */
  baseBackoffMs?: number;
  /** Poll interval in ms for the worker. Default 250. */
  pollIntervalMs?: number;
}

interface QueuedEvent {
  event_id: string;
  idempotency_key: string;
  target_module: string;
  event_type: string;
  payload_json: string;
  status: string;
  attempt_count: number;
  next_retry_at: string | null;
}

/**
 * EventBus — durable, idempotent, crash-safe event processing.
 */
export class EventBus {
  private readonly db: Database.Database;
  private readonly handlers = new Map<string, EventHandler>();
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;
  private readonly pollIntervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private draining = false;

  constructor(db: Database.Database, options: EventBusOptions = {}) {
    this.db = db;
    this.maxAttempts = options.maxAttempts ?? 5;
    this.baseBackoffMs = options.baseBackoffMs ?? 1000;
    this.pollIntervalMs = options.pollIntervalMs ?? 250;
  }

  /** Register a handler for a target module. */
  registerHandler(targetModule: string, handler: EventHandler): void {
    this.handlers.set(targetModule, handler);
  }

  /**
   * Publish an event to the durable queue. The idempotency_key guarantees a
   * duplicate publish (same key) does not create a second row.
   * Returns the event_id, or null if a duplicate was suppressed.
   */
  publish(targetModule: string, eventType: string, payload: unknown, idempotencyKey?: string): string | null {
    const key = idempotencyKey ?? ulid();
    const eventId = ulid();
    try {
      this.db
        .prepare(
          `INSERT INTO event_queue
             (event_id, idempotency_key, target_module, event_type, payload_json, status, attempt_count, next_retry_at)
           VALUES (?, ?, ?, ?, ?, 'PENDING', 0, NULL)`,
        )
        .run(eventId, key, targetModule, eventType, JSON.stringify(payload));
      return eventId;
    } catch (err) {
      // UNIQUE constraint on idempotency_key -> duplicate suppressed.
      if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) {
        return null;
      }
      throw err;
    }
  }

  /**
   * Crash recovery: reset any rows stuck in PROCESSING back to PENDING so the
   * worker resumes idempotently (Section 8.1 step 4).
   */
  recoverInFlight(): number {
    const info = this.db
      .prepare(`UPDATE event_queue SET status = 'PENDING' WHERE status = 'PROCESSING'`)
      .run();
    return info.changes;
  }

  /** Start the background worker. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => {
      void this.drainOnce();
    }, this.pollIntervalMs);
    // Don't keep the process alive solely for the worker.
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  /** Stop the background worker. */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.running = false;
  }

  /** Modules that currently have a consumer. */
  handledModules(): string[] {
    return [...this.handlers.keys()];
  }

  /**
   * Process due PENDING events once. Exposed for tests and manual draining.
   * Returns the number of events processed to DONE in this pass.
   */
  async drainOnce(): Promise<number> {
    const modules = this.handledModules();
    if (this.draining || modules.length === 0) return 0;
    this.draining = true;
    try {
      return await this.drainModules(modules);
    } finally {
      this.draining = false;
    }
  }

  private async drainModules(modules: string[]): Promise<number> {
    let processed = 0;
    // Grab due events (PENDING and now <= next_retry_at or next_retry_at null).
    const due = this.db
      .prepare(
        `SELECT event_id, idempotency_key, target_module, event_type, payload_json, attempt_count
         FROM event_queue
         WHERE status = 'PENDING' AND (next_retry_at IS NULL OR next_retry_at <= ?)
           AND target_module IN (${modules.map(() => '?').join(',')})
         ORDER BY event_id ASC
         LIMIT 50`,
      )
      .all(new Date().toISOString(), ...modules) as QueuedEvent[];

    for (const ev of due) {
      // Mark PROCESSING (claim).
      this.db
        .prepare(`UPDATE event_queue SET status = 'PROCESSING', attempt_count = attempt_count + 1 WHERE event_id = ?`)
        .run(ev.event_id);

      const handler = this.handlers.get(ev.target_module)!;

      try {
        await handler(JSON.parse(ev.payload_json));
        this.db.prepare(`UPDATE event_queue SET status = 'DONE', last_error = NULL WHERE event_id = ?`).run(ev.event_id);
        processed++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const attempts = ev.attempt_count + 1;
        if (err instanceof RetryLater) {
          this.db
            .prepare(`UPDATE event_queue SET status = 'PENDING', attempt_count = attempt_count - 1, next_retry_at = ?, last_error = ? WHERE event_id = ?`)
            .run(new Date(Date.now() + this.baseBackoffMs * 3).toISOString(), message, ev.event_id);
        } else if (attempts >= this.maxAttempts) {
          this.db
            .prepare(`UPDATE event_queue SET status = 'DEAD_LETTER', last_error = ? WHERE event_id = ?`)
            .run(message, ev.event_id);
        } else {
          const backoff = this.baseBackoffMs * 2 ** (attempts - 1);
          const nextRetry = new Date(Date.now() + backoff).toISOString();
          this.db
            .prepare(`UPDATE event_queue SET status = 'PENDING', next_retry_at = ?, last_error = ? WHERE event_id = ?`)
            .run(nextRetry, message, ev.event_id);
        }
      }
    }
    return processed;
  }
}

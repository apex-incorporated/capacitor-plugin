/**
 * Batch sender with exponential-backoff retries.
 *
 * Drains the offline queue by sending events in batches to `/api/events`.
 * Retries on 5xx and network errors with exponential backoff (1s, 2s, 4s).
 * Gives up after 3 attempts per batch — events remain in the queue for a
 * future flush attempt but are marked with incremented `attempts` so old
 * failing events don't block new ones indefinitely.
 *
 * The fetch function is injectable for testing and to allow future runtimes
 * to swap in native HTTP clients (e.g. on restricted networks).
 */

import type { OfflineQueue, QueuedEvent } from "./offline-queue";

export interface BatchSenderOptions {
  /** API base URL. Default `https://api.apex.inc`. */
  apiUrl?: string;
  /** Project key attached to each request. Required. */
  projectKey: string;
  /** Max events sent per batch. Default 50. */
  batchSize?: number;
  /** Max retry attempts before giving up on a batch. Default 3. */
  maxRetries?: number;
  /** Base backoff delay in milliseconds. Default 1000. */
  baseBackoffMs?: number;
  /** Injectable fetch (Node, test mocks, custom runtimes). */
  fetchFn?: typeof fetch;
  /** Injectable sleep for testing (must return a Promise that resolves). */
  sleepFn?: (ms: number) => Promise<void>;
  /** Platform header to include (`ios` / `android`). */
  platformHeader?: "ios" | "android" | "web";
  /** Enable verbose logs. */
  debug?: boolean;
}

export interface FlushResult {
  flushed: number;
  remaining: number;
  attemptedBatches: number;
  lastError?: string;
}

export class BatchSender {
  private readonly apiUrl: string;
  private readonly projectKey: string;
  private readonly batchSize: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly platformHeader?: "ios" | "android" | "web";
  private readonly debug: boolean;

  constructor(options: BatchSenderOptions) {
    this.apiUrl = (options.apiUrl ?? "https://api.apex.inc").replace(/\/+$/, "");
    this.projectKey = options.projectKey;
    this.batchSize = options.batchSize ?? 50;
    this.maxRetries = options.maxRetries ?? 3;
    this.baseBackoffMs = options.baseBackoffMs ?? 1000;
    this.fetchFn = options.fetchFn ?? (globalThis.fetch?.bind(globalThis) as typeof fetch);
    this.sleepFn =
      options.sleepFn ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    this.platformHeader = options.platformHeader;
    this.debug = options.debug ?? false;

    if (!this.fetchFn) {
      throw new Error("BatchSender: fetch is not available. Provide options.fetchFn.");
    }
  }

  /**
   * Flushes as many events from the queue as possible, one batch at a time,
   * with exponential backoff on retryable failures. Stops early on
   * non-retryable errors (400/401/403) and leaves remaining events queued.
   */
  async flush(queue: OfflineQueue): Promise<FlushResult> {
    let flushed = 0;
    let attemptedBatches = 0;
    let lastError: string | undefined;

    while (true) {
      const batch = await queue.peek(this.batchSize);
      if (batch.length === 0) break;
      attemptedBatches += 1;

      const outcome = await this.sendBatchWithRetry(batch);

      if (outcome.status === "success") {
        const eventIds = batch.map((q) => q.event.id).filter((id): id is string => !!id);
        await queue.markSent(eventIds);
        flushed += batch.length;
      } else if (outcome.status === "retryable_exhausted") {
        const eventIds = batch.map((q) => q.event.id).filter((id): id is string => !!id);
        await queue.markFailed(eventIds);
        lastError = outcome.error;
        break; // leave for next flush cycle
      } else {
        // Non-retryable: leave events in place but stop flushing.
        lastError = outcome.error;
        break;
      }
    }

    const remaining = await queue.size();
    return { flushed, remaining, attemptedBatches, lastError };
  }

  private async sendBatchWithRetry(
    batch: QueuedEvent[],
  ): Promise<
    | { status: "success" }
    | { status: "retryable_exhausted"; error: string }
    | { status: "non_retryable"; error: string }
  > {
    let lastError = "unknown";
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        const response = await this.postBatch(batch);

        if (response.ok) {
          return { status: "success" };
        }

        // Non-retryable client errors — leave events, surface to caller.
        if (response.status >= 400 && response.status < 500) {
          return { status: "non_retryable", error: `HTTP ${response.status}` };
        }

        // Retryable: 5xx or unknown. Fall through to backoff.
        lastError = `HTTP ${response.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }

      if (attempt < this.maxRetries - 1) {
        const backoff = this.baseBackoffMs * 2 ** attempt;
        if (this.debug) {
          console.log(
            `[apex-capacitor] batch-sender retry ${attempt + 1}/${this.maxRetries - 1} in ${backoff}ms (${lastError})`,
          );
        }
        await this.sleepFn(backoff);
      }
    }

    return { status: "retryable_exhausted", error: lastError };
  }

  private async postBatch(batch: QueuedEvent[]): Promise<Response> {
    const body = {
      projectKey: this.projectKey,
      events: batch.map((q) => q.event),
    };

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Apex-Project-Key": this.projectKey,
    };
    if (this.platformHeader) {
      headers["X-Apex-Platform"] = this.platformHeader;
    }

    return this.fetchFn(`${this.apiUrl}/api/events`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  }
}

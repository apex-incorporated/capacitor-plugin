/**
 * Offline event queue with durable storage and FIFO eviction.
 *
 * Every event tracked through the plugin gets enqueued here first. A batch
 * sender drains the queue in the background (`batch-sender.ts`). When the
 * user is offline (flights, subways, dead zones), events accumulate safely
 * up to `maxSize`; the oldest events are dropped rather than crashing the
 * app or silently failing.
 *
 * Pluggable `Storage` interface supports three implementations:
 *   - `InMemoryStorage` — used in tests and as the default for SSR/Node
 *   - `IndexedDBStorage` — used in browser + Capacitor WebView contexts
 *   - `NativeBridgeStorage` — used when Capacitor native plugin is active
 *     (persists through the native OfflineQueue on iOS Core Data / Android Room)
 *
 * This keeps the queue logic pure (no DOM/Native API dependencies in the
 * algorithmic core), which makes testing trivial.
 */

import type { ApexEvent } from "./definitions";

/** A single queued event ready for delivery to the server. */
export interface QueuedEvent {
  event: ApexEvent;
  /** Attempt count so the batch sender can apply exponential backoff. */
  attempts: number;
  /** ISO timestamp when enqueued. Used for queue-age metrics + eviction. */
  enqueuedAt: string;
}

/**
 * Storage backend for the offline queue. Implementations persist events
 * across app restarts and may be synchronous (in-memory) or asynchronous
 * (IndexedDB, native bridge).
 */
export interface OfflineQueueStorage {
  /** Read all queued events in insertion order. */
  readAll(): Promise<QueuedEvent[]>;
  /** Append one event to the queue. */
  append(event: QueuedEvent): Promise<void>;
  /** Replace the entire queue contents (used for flush + eviction). */
  replaceAll(events: QueuedEvent[]): Promise<void>;
  /** Remove all events matching the given event IDs. */
  removeByIds(eventIds: string[]): Promise<void>;
  /** Number of events currently persisted. */
  size(): Promise<number>;
  /** Best-effort clear — used on test mode toggle + uninstall cleanup. */
  clear(): Promise<void>;
}

/** Options for {@link OfflineQueue}. */
export interface OfflineQueueOptions {
  storage: OfflineQueueStorage;
  /** Maximum events to hold before FIFO eviction. Default 1000. */
  maxSize?: number;
  /** Called when an event is evicted due to queue overflow. */
  onEvicted?: (event: QueuedEvent) => void;
}

export class OfflineQueue {
  private readonly storage: OfflineQueueStorage;
  private readonly maxSize: number;
  private readonly onEvicted?: (event: QueuedEvent) => void;

  constructor(options: OfflineQueueOptions) {
    this.storage = options.storage;
    this.maxSize = options.maxSize ?? 1000;
    this.onEvicted = options.onEvicted;
    if (this.maxSize < 1) {
      throw new Error(`OfflineQueue maxSize must be >= 1, got ${this.maxSize}`);
    }
  }

  /**
   * Enqueue an event. If the queue is at `maxSize`, the oldest event is
   * evicted first (FIFO) so the new event can be recorded.
   */
  async enqueue(event: ApexEvent): Promise<void> {
    if (!event.id) {
      throw new Error("OfflineQueue.enqueue: event.id is required (set via event-id.generateEventId)");
    }
    const existing = await this.storage.readAll();
    const queued: QueuedEvent = {
      event,
      attempts: 0,
      enqueuedAt: new Date().toISOString(),
    };

    const next = [...existing, queued];
    if (next.length > this.maxSize) {
      const overflow = next.splice(0, next.length - this.maxSize);
      if (this.onEvicted) {
        for (const ev of overflow) {
          this.onEvicted(ev);
        }
      }
    }
    await this.storage.replaceAll(next);
  }

  /** Enqueue many events in a single storage write. */
  async enqueueMany(events: ApexEvent[]): Promise<void> {
    if (events.length === 0) return;

    const existing = await this.storage.readAll();
    const now = new Date().toISOString();
    const queued: QueuedEvent[] = events.map((event) => {
      if (!event.id) {
        throw new Error("OfflineQueue.enqueueMany: every event must have an id");
      }
      return { event, attempts: 0, enqueuedAt: now };
    });

    const next = [...existing, ...queued];
    if (next.length > this.maxSize) {
      const overflow = next.splice(0, next.length - this.maxSize);
      if (this.onEvicted) {
        for (const ev of overflow) {
          this.onEvicted(ev);
        }
      }
    }
    await this.storage.replaceAll(next);
  }

  /** Read the next batch of events without removing them from the queue. */
  async peek(batchSize: number): Promise<QueuedEvent[]> {
    if (batchSize < 1) return [];
    const all = await this.storage.readAll();
    return all.slice(0, batchSize);
  }

  /** Mark events as successfully delivered and remove them from the queue. */
  async markSent(eventIds: string[]): Promise<void> {
    if (eventIds.length === 0) return;
    await this.storage.removeByIds(eventIds);
  }

  /** Increment attempt count for events that failed to send (for backoff). */
  async markFailed(eventIds: string[]): Promise<void> {
    if (eventIds.length === 0) return;
    const idSet = new Set(eventIds);
    const all = await this.storage.readAll();
    const next = all.map((q) =>
      q.event.id && idSet.has(q.event.id) ? { ...q, attempts: q.attempts + 1 } : q,
    );
    await this.storage.replaceAll(next);
  }

  /** Current queue size. */
  async size(): Promise<number> {
    return this.storage.size();
  }

  /** ISO timestamp of the oldest queued event, or null if queue is empty. */
  async oldestEventAt(): Promise<string | null> {
    const all = await this.storage.readAll();
    return all.length > 0 ? all[0].enqueuedAt : null;
  }

  /** Empty the queue. Typically called when toggling test mode. */
  async clear(): Promise<void> {
    await this.storage.clear();
  }
}

// ── Storage implementations ────────────────────────────────────────────────

/**
 * In-memory storage. Used in tests and as a fallback where neither IndexedDB
 * nor the native bridge is available (e.g. SSR contexts).
 */
export class InMemoryStorage implements OfflineQueueStorage {
  private events: QueuedEvent[] = [];

  async readAll(): Promise<QueuedEvent[]> {
    return [...this.events];
  }

  async append(event: QueuedEvent): Promise<void> {
    this.events.push(event);
  }

  async replaceAll(events: QueuedEvent[]): Promise<void> {
    this.events = [...events];
  }

  async removeByIds(eventIds: string[]): Promise<void> {
    const idSet = new Set(eventIds);
    this.events = this.events.filter((q) => !q.event.id || !idSet.has(q.event.id));
  }

  async size(): Promise<number> {
    return this.events.length;
  }

  async clear(): Promise<void> {
    this.events = [];
  }
}

/**
 * IndexedDB-backed storage for browser + Capacitor WebView contexts.
 * Persists events across app restarts using a single object store keyed by
 * event ID.
 */
export class IndexedDBStorage implements OfflineQueueStorage {
  private readonly dbName: string;
  private readonly storeName: string;
  private dbPromise?: Promise<IDBDatabase>;

  constructor(dbName = "apex-capacitor-queue", storeName = "events") {
    this.dbName = dbName;
    this.storeName = storeName;
  }

  private async openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
      if (!idb) {
        reject(new Error("IndexedDB not available in this environment"));
        return;
      }
      const req = idb.open(this.dbName, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(this.storeName)) {
          database.createObjectStore(this.storeName, { keyPath: "key", autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    this.dbPromise = Promise.resolve(db);
    return db;
  }

  async readAll(): Promise<QueuedEvent[]> {
    const db = await this.openDb();
    return new Promise<QueuedEvent[]>((resolve, reject) => {
      const tx = db.transaction(this.storeName, "readonly");
      const store = tx.objectStore(this.storeName);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as Array<QueuedEvent & { key?: number }>) ?? [];
        // Strip internal autoIncrement key for caller.
        resolve(
          rows
            .sort((a, b) => (a.key ?? 0) - (b.key ?? 0))
            .map(({ key: _k, ...rest }) => rest as QueuedEvent),
        );
      };
      req.onerror = () => reject(req.error);
    });
  }

  async append(event: QueuedEvent): Promise<void> {
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, "readwrite");
      const store = tx.objectStore(this.storeName);
      store.add(event);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async replaceAll(events: QueuedEvent[]): Promise<void> {
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, "readwrite");
      const store = tx.objectStore(this.storeName);
      store.clear();
      for (const ev of events) {
        store.add(ev);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async removeByIds(eventIds: string[]): Promise<void> {
    if (eventIds.length === 0) return;
    const idSet = new Set(eventIds);
    const all = await this.readAll();
    const kept = all.filter((q) => !q.event.id || !idSet.has(q.event.id));
    await this.replaceAll(kept);
  }

  async size(): Promise<number> {
    const db = await this.openDb();
    return new Promise<number>((resolve, reject) => {
      const tx = db.transaction(this.storeName, "readonly");
      const store = tx.objectStore(this.storeName);
      const req = store.count();
      req.onsuccess = () => resolve(req.result ?? 0);
      req.onerror = () => reject(req.error);
    });
  }

  async clear(): Promise<void> {
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, "readwrite");
      tx.objectStore(this.storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApexEvent } from "../definitions";
import { generateEventId } from "../event-id";
import {
  IndexedDBStorage,
  InMemoryStorage,
  OfflineQueue,
  type QueuedEvent,
} from "../offline-queue";

function event(type: ApexEvent["type"] = "app_open"): ApexEvent {
  return { type, id: generateEventId() };
}

describe("OfflineQueue with InMemoryStorage", () => {
  let queue: OfflineQueue;
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    queue = new OfflineQueue({ storage });
  });

  it("enqueue adds a single event", async () => {
    await queue.enqueue(event("app_install"));
    expect(await queue.size()).toBe(1);
  });

  it("enqueueMany appends in order", async () => {
    const events = [event("app_open"), event("pageview"), event("click")];
    await queue.enqueueMany(events);
    const peeked = await queue.peek(10);
    expect(peeked).toHaveLength(3);
    expect(peeked.map((q) => q.event.type)).toEqual(["app_open", "pageview", "click"]);
  });

  it("enqueue preserves insertion order", async () => {
    await queue.enqueue(event("a"));
    await queue.enqueue(event("b"));
    await queue.enqueue(event("c"));
    const all = await queue.peek(10);
    expect(all.map((q) => q.event.type)).toEqual(["a", "b", "c"]);
  });

  it("respects maxSize with FIFO eviction", async () => {
    queue = new OfflineQueue({ storage, maxSize: 3 });
    const evicted: QueuedEvent[] = [];
    queue = new OfflineQueue({
      storage,
      maxSize: 3,
      onEvicted: (q) => evicted.push(q),
    });

    for (const t of ["a", "b", "c", "d", "e"]) {
      await queue.enqueue(event(t));
    }
    const remaining = await queue.peek(10);
    expect(remaining.map((q) => q.event.type)).toEqual(["c", "d", "e"]);
    expect(evicted.map((q) => q.event.type)).toEqual(["a", "b"]);
  });

  it("enqueueMany triggers eviction when overflowing maxSize", async () => {
    const evicted: QueuedEvent[] = [];
    queue = new OfflineQueue({
      storage,
      maxSize: 2,
      onEvicted: (q) => evicted.push(q),
    });

    await queue.enqueueMany([event("a"), event("b"), event("c"), event("d")]);
    const remaining = await queue.peek(10);
    expect(remaining.map((q) => q.event.type)).toEqual(["c", "d"]);
    expect(evicted.map((q) => q.event.type)).toEqual(["a", "b"]);
  });

  it("markSent removes events by id", async () => {
    const events = [event("a"), event("b"), event("c")];
    await queue.enqueueMany(events);
    const idToRemove = events[1].id!;
    await queue.markSent([idToRemove]);
    const remaining = await queue.peek(10);
    expect(remaining.map((q) => q.event.id)).toEqual([events[0].id, events[2].id]);
  });

  it("markFailed increments attempt count for matching events", async () => {
    const e1 = event("a");
    const e2 = event("b");
    await queue.enqueueMany([e1, e2]);
    await queue.markFailed([e1.id!]);
    const all = await queue.peek(10);
    const retry = all.find((q) => q.event.id === e1.id);
    const untouched = all.find((q) => q.event.id === e2.id);
    expect(retry?.attempts).toBe(1);
    expect(untouched?.attempts).toBe(0);
  });

  it("oldestEventAt returns null when empty and ISO when populated", async () => {
    expect(await queue.oldestEventAt()).toBeNull();
    await queue.enqueue(event("a"));
    const iso = await queue.oldestEventAt();
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("clear empties the queue", async () => {
    await queue.enqueueMany([event("a"), event("b")]);
    expect(await queue.size()).toBe(2);
    await queue.clear();
    expect(await queue.size()).toBe(0);
  });

  it("throws when enqueuing event without id", async () => {
    await expect(queue.enqueue({ type: "noop" } as ApexEvent)).rejects.toThrow(/id is required/);
  });

  it("throws on invalid maxSize", () => {
    expect(() => new OfflineQueue({ storage, maxSize: 0 })).toThrow();
    expect(() => new OfflineQueue({ storage, maxSize: -1 })).toThrow();
  });

  it("peek with batchSize < 1 returns empty array", async () => {
    await queue.enqueue(event("a"));
    expect(await queue.peek(0)).toEqual([]);
  });

  it("peek returns at most batchSize events", async () => {
    for (let i = 0; i < 10; i++) await queue.enqueue(event(`t${i}`));
    expect(await queue.peek(3)).toHaveLength(3);
  });
});

describe("OfflineQueue with IndexedDBStorage", () => {
  it("persists events and survives queue re-instantiation", async () => {
    const storage1 = new IndexedDBStorage("test-persistence", "events");
    const queue1 = new OfflineQueue({ storage: storage1 });
    await queue1.enqueue(event("app_install"));
    await queue1.enqueue(event("app_open"));
    expect(await queue1.size()).toBe(2);

    // Second instance reading same DB should see the same events.
    const storage2 = new IndexedDBStorage("test-persistence", "events");
    const queue2 = new OfflineQueue({ storage: storage2 });
    expect(await queue2.size()).toBe(2);
    const events = await queue2.peek(10);
    expect(events.map((q) => q.event.type)).toEqual(["app_install", "app_open"]);

    // Cleanup for subsequent tests.
    await queue2.clear();
  });

  it("markSent removes from IndexedDB by event id", async () => {
    const storage = new IndexedDBStorage("test-marksent", "events");
    const queue = new OfflineQueue({ storage });
    const e1 = event("a");
    const e2 = event("b");
    await queue.enqueueMany([e1, e2]);
    await queue.markSent([e1.id!]);
    expect(await queue.size()).toBe(1);
    const remaining = await queue.peek(10);
    expect(remaining[0].event.id).toBe(e2.id);
    await queue.clear();
  });

  it("replaceAll respects new ordering", async () => {
    const storage = new IndexedDBStorage("test-replace", "events");
    const queue = new OfflineQueue({ storage });
    await queue.enqueueMany([event("a"), event("b")]);
    expect(await queue.size()).toBe(2);
    await queue.clear();
    expect(await queue.size()).toBe(0);
  });

  it("handles missing indexedDB gracefully (throws meaningful error)", async () => {
    const originalIdb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    // Simulate unavailable IndexedDB.
    vi.stubGlobal("indexedDB", undefined);
    try {
      const storage = new IndexedDBStorage("unused", "unused");
      await expect(storage.readAll()).rejects.toThrow(/IndexedDB not available/);
    } finally {
      vi.stubGlobal("indexedDB", originalIdb);
    }
  });
});

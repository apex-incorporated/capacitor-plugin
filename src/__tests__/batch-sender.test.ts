import { beforeEach, describe, expect, it, vi } from "vitest";
import { BatchSender } from "../batch-sender";
import { generateEventId } from "../event-id";
import { InMemoryStorage, OfflineQueue } from "../offline-queue";
import type { ApexEvent } from "../definitions";

function event(type = "app_open"): ApexEvent {
  return { type, id: generateEventId() };
}

function buildQueue(events: ApexEvent[]): Promise<OfflineQueue> {
  const queue = new OfflineQueue({ storage: new InMemoryStorage() });
  return queue.enqueueMany(events).then(() => queue);
}

describe("BatchSender", () => {
  const sleepFn = vi.fn((_ms: number) => Promise.resolve());

  beforeEach(() => {
    sleepFn.mockClear();
  });

  it("sends all events in order and marks them sent", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 200 }));
    const queue = await buildQueue([event("a"), event("b"), event("c")]);

    const sender = new BatchSender({
      projectKey: "prj_test",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn,
      batchSize: 10,
    });

    const result = await sender.flush(queue);
    expect(result.flushed).toBe(3);
    expect(result.remaining).toBe(0);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(await queue.size()).toBe(0);
  });

  it("batches by batchSize setting", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 200 }));
    const queue = await buildQueue([
      event("a"),
      event("b"),
      event("c"),
      event("d"),
      event("e"),
    ]);

    const sender = new BatchSender({
      projectKey: "prj_test",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn,
      batchSize: 2,
    });

    const result = await sender.flush(queue);
    expect(result.flushed).toBe(5);
    expect(fetchFn).toHaveBeenCalledTimes(3); // 2, 2, 1
  });

  it("retries with exponential backoff on 5xx", async () => {
    let calls = 0;
    const fetchFn = vi.fn(async () => {
      calls += 1;
      if (calls < 3) return new Response(null, { status: 503 });
      return new Response(null, { status: 200 });
    });
    const queue = await buildQueue([event("a")]);

    const sender = new BatchSender({
      projectKey: "prj_test",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn,
      batchSize: 10,
      baseBackoffMs: 100,
    });

    const result = await sender.flush(queue);
    expect(result.flushed).toBe(1);
    expect(calls).toBe(3);
    // 1st retry after 100ms, 2nd retry after 200ms.
    expect(sleepFn).toHaveBeenCalledWith(100);
    expect(sleepFn).toHaveBeenCalledWith(200);
  });

  it("gives up after maxRetries and leaves events queued", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 503 }));
    const queue = await buildQueue([event("a")]);

    const sender = new BatchSender({
      projectKey: "prj_test",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn,
      batchSize: 10,
      maxRetries: 3,
    });

    const result = await sender.flush(queue);
    expect(result.flushed).toBe(0);
    expect(result.remaining).toBe(1);
    expect(result.lastError).toContain("HTTP 503");
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("stops on non-retryable 4xx and preserves events", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 400 }));
    const queue = await buildQueue([event("a"), event("b")]);

    const sender = new BatchSender({
      projectKey: "prj_test",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn,
    });

    const result = await sender.flush(queue);
    expect(result.flushed).toBe(0);
    expect(result.remaining).toBe(2);
    expect(result.lastError).toContain("HTTP 400");
    // No retries for 4xx.
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("recovers from network errors with retry", async () => {
    let calls = 0;
    const fetchFn = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error("Network unavailable");
      return new Response(null, { status: 200 });
    });
    const queue = await buildQueue([event("a")]);

    const sender = new BatchSender({
      projectKey: "prj_test",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn,
      baseBackoffMs: 100,
    });

    const result = await sender.flush(queue);
    expect(result.flushed).toBe(1);
    expect(calls).toBe(2);
  });

  it("increments attempts on retryable exhaust", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 500 }));
    const queue = await buildQueue([event("a"), event("b")]);

    const sender = new BatchSender({
      projectKey: "prj_test",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn,
      maxRetries: 2,
    });

    await sender.flush(queue);
    const remaining = await queue.peek(10);
    for (const q of remaining) {
      expect(q.attempts).toBe(1);
    }
  });

  it("sends X-Apex-Platform header when configured", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 200 }));
    const queue = await buildQueue([event("a")]);

    const sender = new BatchSender({
      projectKey: "prj_test",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn,
      platformHeader: "ios",
    });

    await sender.flush(queue);

    const [, opts] = fetchFn.mock.calls[0] as [string, RequestInit];
    const headers = opts.headers as Record<string, string>;
    expect(headers["X-Apex-Platform"]).toBe("ios");
    expect(headers["X-Apex-Project-Key"]).toBe("prj_test");
  });

  it("posts JSON body with projectKey + events", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 200 }));
    const ev = event("app_install");
    const queue = await buildQueue([ev]);

    const sender = new BatchSender({
      projectKey: "prj_xyz",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn,
    });

    await sender.flush(queue);

    const [, opts] = fetchFn.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(opts.body as string);
    expect(body.projectKey).toBe("prj_xyz");
    expect(body.events).toHaveLength(1);
    expect(body.events[0].type).toBe("app_install");
    expect(body.events[0].id).toBe(ev.id);
  });

  it("constructs correct URL from apiUrl", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 200 }));
    const queue = await buildQueue([event("a")]);

    const sender = new BatchSender({
      apiUrl: "https://api.example.com/",
      projectKey: "prj_test",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn,
    });

    await sender.flush(queue);

    const [url] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/api/events");
  });
});

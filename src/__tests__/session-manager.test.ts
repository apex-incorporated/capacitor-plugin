import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionManager, type SessionSnapshot } from "../session-manager";

describe("SessionManager", () => {
  let now: number;
  const clock = () => now;

  // Manual scheduler so we can trigger timeouts deterministically.
  const pendingTimers: Array<{ id: number; cb: () => void; fireAt: number }> = [];
  let nextId = 1;
  const scheduler = {
    setTimeout: (cb: () => void, ms: number): number => {
      const id = nextId++;
      pendingTimers.push({ id, cb, fireAt: now + ms });
      return id;
    },
    clearTimeout: (id: number): void => {
      const idx = pendingTimers.findIndex((t) => t.id === id);
      if (idx >= 0) pendingTimers.splice(idx, 1);
    },
  };

  function advanceTo(targetMs: number): void {
    now = targetMs;
    const due = pendingTimers.filter((t) => t.fireAt <= now);
    for (const t of due) {
      const idx = pendingTimers.indexOf(t);
      if (idx >= 0) pendingTimers.splice(idx, 1);
      t.cb();
    }
  }

  beforeEach(() => {
    now = Date.parse("2026-04-17T00:00:00Z");
    pendingTimers.length = 0;
    nextId = 1;
  });

  afterEach(() => {
    pendingTimers.length = 0;
  });

  it("emits sessionStart on first recordActivity", () => {
    const onStart = vi.fn();
    const sm = new SessionManager({ now: clock, scheduler, onSessionStart: onStart });
    const s = sm.recordActivity();

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(s.eventCount).toBe(1);
    expect(s.sessionId).toMatch(/^[0-9a-f]{8}-/);
  });

  it("does NOT emit sessionStart on subsequent activity within window", () => {
    const onStart = vi.fn();
    const sm = new SessionManager({ now: clock, scheduler, onSessionStart: onStart });

    sm.recordActivity();
    now += 60 * 1000; // +1 minute
    sm.recordActivity();
    now += 60 * 1000;
    sm.recordActivity();

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(sm.getCurrent()?.eventCount).toBe(3);
  });

  it("preserves sessionId across activity within window", () => {
    const sm = new SessionManager({ now: clock, scheduler });
    const s1 = sm.recordActivity();
    now += 5 * 60 * 1000;
    const s2 = sm.recordActivity();
    expect(s1.sessionId).toBe(s2.sessionId);
  });

  it("ends session after 30min inactivity and fires sessionEnd", () => {
    const onEnd = vi.fn();
    const sm = new SessionManager({ now: clock, scheduler, onSessionEnd: onEnd });

    sm.recordActivity();
    advanceTo(now + 30 * 60 * 1000 + 1); // 30min + 1ms

    expect(onEnd).toHaveBeenCalledTimes(1);
    const ended = onEnd.mock.calls[0][0] as SessionSnapshot;
    expect(ended.endedAt).toBeDefined();
    expect(ended.durationSeconds).toBeGreaterThanOrEqual(0);
    expect(sm.getCurrent()).toBeNull();
  });

  it("starts a fresh session after a previous one timed out", () => {
    const starts: string[] = [];
    const sm = new SessionManager({
      now: clock,
      scheduler,
      onSessionStart: (s) => starts.push(s.sessionId),
    });

    sm.recordActivity();
    advanceTo(now + 30 * 60 * 1000 + 1);
    expect(sm.getCurrent()).toBeNull();

    now += 60 * 1000;
    sm.recordActivity();
    expect(starts).toHaveLength(2);
    expect(starts[0]).not.toBe(starts[1]);
  });

  it("endSession computes durationSeconds correctly", () => {
    const onEnd = vi.fn();
    const sm = new SessionManager({ now: clock, scheduler, onSessionEnd: onEnd });

    sm.recordActivity();
    now += 15 * 60 * 1000; // +15 min
    sm.endSession();

    const ended = onEnd.mock.calls[0][0] as SessionSnapshot;
    expect(ended.durationSeconds).toBe(15 * 60);
  });

  it("endSession is a no-op when no active session", () => {
    const onEnd = vi.fn();
    const sm = new SessionManager({ now: clock, scheduler, onSessionEnd: onEnd });
    sm.endSession();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it("forceStart ends current and begins new session", () => {
    const startCalls: string[] = [];
    const endCalls: string[] = [];
    const sm = new SessionManager({
      now: clock,
      scheduler,
      onSessionStart: (s) => startCalls.push(s.sessionId),
      onSessionEnd: (s) => endCalls.push(s.sessionId),
    });

    sm.recordActivity();
    const firstId = startCalls[0];
    sm.forceStart();

    expect(endCalls).toEqual([firstId]);
    expect(startCalls).toHaveLength(2);
    expect(startCalls[0]).not.toBe(startCalls[1]);
  });

  it("honors custom timeoutMinutes", () => {
    const onEnd = vi.fn();
    const sm = new SessionManager({
      now: clock,
      scheduler,
      timeoutMinutes: 5,
      onSessionEnd: onEnd,
    });

    sm.recordActivity();
    advanceTo(now + 5 * 60 * 1000 + 1);

    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("recordActivity resets the inactivity timer", () => {
    const onEnd = vi.fn();
    const sm = new SessionManager({ now: clock, scheduler, onSessionEnd: onEnd });

    sm.recordActivity();
    now += 20 * 60 * 1000; // 20 min in
    sm.recordActivity(); // reset
    advanceTo(now + 25 * 60 * 1000); // only 25 min since reset, not 30

    expect(onEnd).not.toHaveBeenCalled();
  });
});

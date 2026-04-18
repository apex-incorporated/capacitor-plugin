/**
 * Mobile session manager.
 *
 * Defines the boundaries of a user's interaction with the app. A session
 * starts on the first event after inactivity and ends when either
 *   (a) no events arrive for `timeoutMinutes` (default 30), or
 *   (b) the app is force-backgrounded and the OS reclaims memory.
 *
 * Emits `session_start` and `session_end` events that plug directly into the
 * server's MSESSION# rollup (Phase 1c). The timeout is configurable and the
 * clock is injectable for deterministic testing.
 */

import { generateEventId } from "./event-id";

export interface SessionSnapshot {
  sessionId: string;
  startedAt: string;
  lastActivityAt: string;
  eventCount: number;
  endedAt?: string;
  durationSeconds?: number;
}

export interface SessionManagerOptions {
  /** Inactivity window after which a session ends. Default 30 minutes. */
  timeoutMinutes?: number;
  /** Called when a new session starts (emits `session_start` server-side). */
  onSessionStart?: (session: SessionSnapshot) => void;
  /** Called when a session ends (emits `session_end` server-side). */
  onSessionEnd?: (session: SessionSnapshot) => void;
  /** Injectable clock for deterministic testing. Defaults to `Date.now()`. */
  now?: () => number;
  /** Injectable `setTimeout` / `clearTimeout` for deterministic testing. */
  scheduler?: {
    setTimeout: (callback: () => void, ms: number) => number;
    clearTimeout: (handle: number) => void;
  };
}

export class SessionManager {
  private readonly timeoutMs: number;
  private readonly onSessionStart?: (session: SessionSnapshot) => void;
  private readonly onSessionEnd?: (session: SessionSnapshot) => void;
  private readonly now: () => number;
  private readonly setTimeoutFn: (cb: () => void, ms: number) => number;
  private readonly clearTimeoutFn: (handle: number) => void;
  private current: SessionSnapshot | null = null;
  private timeoutHandle: number | null = null;

  constructor(options: SessionManagerOptions = {}) {
    this.timeoutMs = (options.timeoutMinutes ?? 30) * 60 * 1000;
    this.onSessionStart = options.onSessionStart;
    this.onSessionEnd = options.onSessionEnd;
    this.now = options.now ?? (() => Date.now());
    const defaultScheduler = {
      setTimeout: (cb: () => void, ms: number): number =>
        setTimeout(cb, ms) as unknown as number,
      clearTimeout: (handle: number): void =>
        clearTimeout(handle as unknown as ReturnType<typeof setTimeout>),
    };
    const scheduler = options.scheduler ?? defaultScheduler;
    this.setTimeoutFn = scheduler.setTimeout;
    this.clearTimeoutFn = scheduler.clearTimeout;
  }

  /**
   * Records user activity. Starts a new session if none is active, otherwise
   * resets the inactivity timeout. Returns the current session snapshot.
   */
  recordActivity(): SessionSnapshot {
    const nowMs = this.now();
    const isoNow = new Date(nowMs).toISOString();

    if (!this.current) {
      this.current = {
        sessionId: generateEventId(),
        startedAt: isoNow,
        lastActivityAt: isoNow,
        eventCount: 1,
      };
      if (this.onSessionStart) this.onSessionStart({ ...this.current });
    } else {
      this.current = {
        ...this.current,
        lastActivityAt: isoNow,
        eventCount: this.current.eventCount + 1,
      };
    }

    this.scheduleTimeout();
    return { ...this.current };
  }

  /**
   * Explicitly ends the current session immediately. Fires `onSessionEnd`.
   * No-op if no session is active.
   */
  endSession(): void {
    if (!this.current) return;
    this.clearTimeout();

    const nowMs = this.now();
    const startedMs = Date.parse(this.current.startedAt);
    const durationSeconds = Math.max(0, Math.floor((nowMs - startedMs) / 1000));

    const ended: SessionSnapshot = {
      ...this.current,
      endedAt: new Date(nowMs).toISOString(),
      durationSeconds,
    };

    if (this.onSessionEnd) this.onSessionEnd(ended);
    this.current = null;
  }

  /** Returns the current session snapshot, or null. */
  getCurrent(): SessionSnapshot | null {
    return this.current ? { ...this.current } : null;
  }

  /** Force-starts a new session, ending any current one. */
  forceStart(): SessionSnapshot {
    if (this.current) this.endSession();
    return this.recordActivity();
  }

  private scheduleTimeout(): void {
    this.clearTimeout();
    this.timeoutHandle = this.setTimeoutFn(() => {
      this.endSession();
    }, this.timeoutMs);
  }

  private clearTimeout(): void {
    if (this.timeoutHandle !== null) {
      this.clearTimeoutFn(this.timeoutHandle);
      this.timeoutHandle = null;
    }
  }
}

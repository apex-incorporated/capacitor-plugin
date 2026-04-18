/**
 * Web fallback implementation of `ApexCapacitorPlugin`.
 *
 * Runs when the app is in a browser or Capacitor PWA context where no native
 * iOS/Android bridge is present. Provides best-effort behavior for every
 * method — identifiers return null, ATT is a no-op (returns `authorized`),
 * SKAN is a no-op, deep links come from `window.location`, and events are
 * batched + sent over fetch via the normal offline queue.
 *
 * This module deliberately keeps the heavy lifting (queue, session, batch)
 * in separate files so unit tests can cover them without DOM mocking.
 */

import { WebPlugin } from "@capacitor/core";
import type {
  AdvertisingIdResult,
  ApexCapacitorPlugin,
  ApexEvent,
  AttStatus,
  DeviceInfo,
  FlushResult,
  InitializeOptions,
  QueueStatus,
  SessionInfo,
  SkanCoarseValue,
} from "./definitions";
import { BatchSender } from "./batch-sender";
import { generateEventId, isValidEventId } from "./event-id";
import { IndexedDBStorage, InMemoryStorage, OfflineQueue } from "./offline-queue";
import { SessionManager, type SessionSnapshot } from "./session-manager";

const VISITOR_ID_KEY = "apex.visitorId";

export class ApexCapacitorWeb extends WebPlugin implements ApexCapacitorPlugin {
  private queue?: OfflineQueue;
  private session?: SessionManager;
  private sender?: BatchSender;
  private visitorId?: string;
  private testMode = false;
  private debug = false;
  private initialized = false;

  async initialize(options: InitializeOptions): Promise<void> {
    if (this.initialized) return;

    this.testMode = options.testMode ?? false;
    this.debug = options.debug ?? false;

    const storage =
      typeof indexedDB !== "undefined" ? new IndexedDBStorage() : new InMemoryStorage();
    this.queue = new OfflineQueue({
      storage,
      maxSize: options.offlineQueueMaxSize ?? 1000,
      onEvicted: (ev) => {
        if (this.debug) console.warn("[apex-capacitor] queue eviction", ev.event.id);
      },
    });

    this.session = new SessionManager({
      timeoutMinutes: options.sessionTimeoutMinutes ?? 30,
      onSessionStart: (s) => this.emitSession("sessionStart", s),
      onSessionEnd: (s) => this.emitSession("sessionEnd", s),
    });

    this.sender = new BatchSender({
      apiUrl: options.apiUrl,
      projectKey: options.projectKey,
      platformHeader: "web",
      debug: this.debug,
    });

    this.visitorId = this.loadOrCreateVisitorId();
    this.initialized = true;
  }

  async requestTrackingAuthorization(): Promise<{ status: AttStatus }> {
    return { status: "authorized" };
  }

  async getTrackingStatus(): Promise<{ status: AttStatus }> {
    return { status: "authorized" };
  }

  async getAdvertisingId(): Promise<AdvertisingIdResult> {
    return { id: null, fallback: null };
  }

  async getInstallReferrer(): Promise<{ referrer: string | null }> {
    return { referrer: null };
  }

  async getVisitorId(): Promise<{ visitorId: string }> {
    if (!this.visitorId) {
      this.visitorId = this.loadOrCreateVisitorId();
    }
    return { visitorId: this.visitorId };
  }

  async setVisitorId(options: { visitorId: string }): Promise<void> {
    this.visitorId = options.visitorId;
    this.saveVisitorId(options.visitorId);
  }

  async updateConversionValue(_options: {
    fineValue: number;
    coarseValue?: SkanCoarseValue;
  }): Promise<void> {
    // No-op on web / non-iOS.
  }

  async getInitialDeepLink(): Promise<{ url: string | null }> {
    if (typeof window !== "undefined" && window.location) {
      return { url: window.location.href };
    }
    return { url: null };
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    // Best-effort on web — mostly placeholders so callers get consistent shape.
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const locale = typeof navigator !== "undefined" ? navigator.language : "en-US";
    const tz =
      typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
    return {
      platform: "android" as const, // Web falls back to android shape; native overrides when present.
      osVersion: "unknown",
      model: ua.substring(0, 64),
      appVersion: "0.0.0",
      bundleId: typeof location !== "undefined" ? location.host : "web",
      timezone: tz,
      locale,
    };
  }

  async startSession(): Promise<{ sessionId: string }> {
    this.ensureInitialized();
    const snapshot = this.session!.forceStart();
    return { sessionId: snapshot.sessionId };
  }

  async endSession(): Promise<void> {
    if (!this.session) return;
    this.session.endSession();
  }

  async getCurrentSession(): Promise<SessionInfo> {
    const current = this.session?.getCurrent() ?? null;
    return {
      sessionId: current?.sessionId ?? null,
      startedAt: current?.startedAt ?? null,
    };
  }

  async track(event: ApexEvent): Promise<void> {
    this.ensureInitialized();

    const sessionSnapshot = this.session!.recordActivity();
    const stamped: ApexEvent = {
      ...event,
      id: event.id ?? generateEventId(),
      timestamp: event.timestamp ?? new Date().toISOString(),
      sessionId: event.sessionId ?? sessionSnapshot.sessionId,
    };

    if (this.testMode) {
      stamped.data = { ...(stamped.data ?? {}), __testMode: true };
    }
    if (stamped.id && !isValidEventId(stamped.id)) {
      // Developer mis-set id — overwrite rather than fail the track() call.
      if (this.debug) console.warn("[apex-capacitor] invalid event.id, regenerating");
      stamped.id = generateEventId();
    }

    await this.queue!.enqueue(stamped);
    // Attempt delivery; errors are swallowed — events stay queued for next flush.
    void this.sender!.flush(this.queue!).catch((err) => {
      if (this.debug) console.warn("[apex-capacitor] flush error", err);
    });
  }

  async getQueueSize(): Promise<QueueStatus> {
    if (!this.queue) return { count: 0, oldestEventAt: null };
    const [count, oldestEventAt] = await Promise.all([
      this.queue.size(),
      this.queue.oldestEventAt(),
    ]);
    return { count, oldestEventAt };
  }

  async flushQueue(): Promise<FlushResult> {
    this.ensureInitialized();
    const result = await this.sender!.flush(this.queue!);
    return { flushed: result.flushed, remaining: result.remaining };
  }

  async setTestMode(options: { enabled: boolean }): Promise<void> {
    this.testMode = options.enabled;
  }

  async removeAllListeners(): Promise<void> {
    await super.removeAllListeners();
  }

  private emitSession(
    eventName: "sessionStart" | "sessionEnd",
    session: SessionSnapshot,
  ): void {
    const payload =
      eventName === "sessionStart"
        ? { sessionId: session.sessionId }
        : {
            sessionId: session.sessionId,
            durationSeconds: session.durationSeconds ?? 0,
          };
    this.notifyListeners(eventName, payload);
  }

  private loadOrCreateVisitorId(): string {
    if (typeof localStorage !== "undefined") {
      const existing = localStorage.getItem(VISITOR_ID_KEY);
      if (existing) return existing;
      const fresh = generateEventId();
      try {
        localStorage.setItem(VISITOR_ID_KEY, fresh);
      } catch {
        // Storage quota / private mode — fall through to in-memory.
      }
      return fresh;
    }
    return generateEventId();
  }

  private saveVisitorId(id: string): void {
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem(VISITOR_ID_KEY, id);
      } catch {
        // ignore
      }
    }
  }

  private ensureInitialized(): void {
    if (!this.initialized || !this.queue || !this.session || !this.sender) {
      throw new Error("Apex plugin not initialized. Call initialize() before using other methods.");
    }
  }
}

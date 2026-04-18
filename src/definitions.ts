/**
 * Public TypeScript interface for `@apex-inc/capacitor-plugin`.
 *
 * These types define the contract between the JS layer (this package) and
 * the native iOS (Swift, MMP-004) and Android (Kotlin, MMP-005) implementations.
 * Shape changes are breaking after 1.0.0.
 *
 * Pairs with `apex.js` (the web snippet) when loaded inside a Capacitor
 * WebView — shared visitor ID, shared session, shared events via one backend.
 * See `plans/mobile-measurement-platform.md` Phase 1b for scope and rationale.
 */

import type { PluginListenerHandle } from "@capacitor/core";

/** iOS App Tracking Transparency authorization status. */
export type AttStatus = "authorized" | "denied" | "restricted" | "not-determined";

/** Supported tracking platforms. */
export type ApexPlatform = "ios" | "android" | "web";

/** Fallback source when the primary advertising identifier is unavailable. */
export type AdvertisingIdFallback = "idfv" | "android_id" | null;

/** Coarse SKAN 4.0 conversion value. */
export type SkanCoarseValue = "low" | "medium" | "high";

/**
 * Cross-platform tracking event mirroring the server `TrackingEvent` shape.
 * The plugin batches and sends these to `/api/events` via {@link ApexCapacitorPlugin.track}.
 */
export interface ApexEvent {
  /** Event type — matches server `TrackingEventType`. */
  type: string;
  /** Client-generated UUIDv4. Auto-filled by `track()` if omitted. */
  id?: string;
  /** Session ID — auto-managed by session manager when omitted. */
  sessionId?: string;
  /** ISO timestamp of when the event occurred (client clock). Auto-filled if omitted. */
  timestamp?: string;
  /** URL or deep-link path associated with the event (default: current route). */
  url?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  experimentId?: string;
  variant?: string;
  /** Typed payload for in-app purchases. */
  purchase?: {
    productId: string;
    amount: number;
    currency: string;
    transactionId: string;
    receiptData?: string;
    isRestored?: boolean;
  };
  /** Typed payload for subscription lifecycle. */
  subscription?: {
    productId: string;
    action:
      | "started"
      | "renewed"
      | "cancelled"
      | "expired"
      | "grace_period"
      | "paused"
      | "resumed"
      | "trial_started"
      | "trial_converted"
      | "trial_expired";
    amount?: number;
    currency?: string;
    periodType?: "monthly" | "yearly" | "weekly" | "custom";
    transactionId?: string;
    expiresAt?: string;
    isTrial?: boolean;
  };
  /** Unstructured additional context. */
  data?: Record<string, unknown>;
}

/** Options for {@link ApexCapacitorPlugin.initialize}. */
export interface InitializeOptions {
  /** Project key from the Apex dashboard. Required. */
  projectKey: string;
  /** API base URL. Defaults to `https://api.apex.inc`. */
  apiUrl?: string;
  /** Tag subsequent events as test mode (excluded from production analytics). */
  testMode?: boolean;
  /** Session timeout in minutes. Default 30. */
  sessionTimeoutMinutes?: number;
  /** Maximum queued events before FIFO eviction kicks in. Default 1000. */
  offlineQueueMaxSize?: number;
  /** Enable verbose console logging. Default false. */
  debug?: boolean;
}

/** Return value of {@link ApexCapacitorPlugin.getAdvertisingId}. */
export interface AdvertisingIdResult {
  /** The advertising identifier, or null when completely unavailable. */
  id: string | null;
  /** When `id` is null/zero, indicates which fallback is in use. */
  fallback: AdvertisingIdFallback;
}

/** Device metadata returned by {@link ApexCapacitorPlugin.getDeviceInfo}. */
export interface DeviceInfo {
  platform: "ios" | "android";
  osVersion: string;
  model: string;
  appVersion: string;
  bundleId: string;
  timezone: string;
  locale: string;
}

/** Summary of offline-queue state. */
export interface QueueStatus {
  /** Number of events currently pending send. */
  count: number;
  /** ISO timestamp of the oldest queued event, or null if queue is empty. */
  oldestEventAt: string | null;
}

/** Outcome of {@link ApexCapacitorPlugin.flushQueue}. */
export interface FlushResult {
  /** Events successfully sent during this flush. */
  flushed: number;
  /** Events that remain in the queue (failed + not attempted). */
  remaining: number;
}

/** Current session summary. */
export interface SessionInfo {
  sessionId: string | null;
  startedAt: string | null;
}

/**
 * The primary plugin contract. Matches Phase 1b API surface locked in
 * `plans/mobile-measurement-platform.md`.
 */
export interface ApexCapacitorPlugin {
  // ── Lifecycle ──────────────────────────────────────────────────────────

  /**
   * Initializes the plugin. Must be called once before any other method.
   * Registers push notification handlers, seeds the offline queue from native
   * storage, and starts the session manager.
   */
  initialize(options: InitializeOptions): Promise<void>;

  // ── iOS App Tracking Transparency ──────────────────────────────────────

  /**
   * Requests ATT permission on iOS (presents the system prompt once per
   * install). No-op on Android — returns `"authorized"`.
   */
  requestTrackingAuthorization(): Promise<{ status: AttStatus }>;

  /**
   * Returns the current ATT status without prompting. Android always returns
   * `"authorized"`.
   */
  getTrackingStatus(): Promise<{ status: AttStatus }>;

  // ── Identifiers ────────────────────────────────────────────────────────

  /**
   * Returns IDFA (iOS) or GAID (Android). When unavailable (ATT denied or LAT
   * enabled), returns a fallback with `fallback` indicating which identifier
   * was substituted.
   */
  getAdvertisingId(): Promise<AdvertisingIdResult>;

  /**
   * Android: returns decoded Play Install Referrer string on first launch.
   * iOS: returns `{ referrer: null }` (no equivalent).
   */
  getInstallReferrer(): Promise<{ referrer: string | null }>;

  /** Gets the plugin-managed visitor ID. */
  getVisitorId(): Promise<{ visitorId: string }>;

  /** Overrides the visitor ID (e.g. after login). Persists to native storage. */
  setVisitorId(options: { visitorId: string }): Promise<void>;

  // ── SKAdNetwork (iOS only) ─────────────────────────────────────────────

  /**
   * Updates the SKAdNetwork 4.0 postback conversion value. No-op on Android.
   * `fineValue` is 0-63 (fine conversion value); `coarseValue` is optional
   * for SKAN 4.0's coarse-grained reporting.
   */
  updateConversionValue(options: {
    fineValue: number;
    coarseValue?: SkanCoarseValue;
  }): Promise<void>;

  // ── Deep Linking ───────────────────────────────────────────────────────

  /**
   * Returns the URL the app was opened with on cold start (Universal Link on
   * iOS, App Link on Android). Returns `{ url: null }` if launched without a
   * link. Use the `deepLink` listener for subsequent warm-start links.
   */
  getInitialDeepLink(): Promise<{ url: string | null }>;

  // ── Device Info ────────────────────────────────────────────────────────

  getDeviceInfo(): Promise<DeviceInfo>;

  // ── Sessions ───────────────────────────────────────────────────────────

  /** Force-starts a new session, ending any current one. */
  startSession(): Promise<{ sessionId: string }>;

  /** Ends the current session immediately. */
  endSession(): Promise<void>;

  /** Returns info about the current session, or null fields if none. */
  getCurrentSession(): Promise<SessionInfo>;

  // ── Events ─────────────────────────────────────────────────────────────

  /**
   * Enqueues an event for delivery. If network is available, events are
   * batched and sent within ~1s; otherwise they persist in the offline queue
   * until `flushQueue()` succeeds.
   */
  track(event: ApexEvent): Promise<void>;

  /** Current offline queue status (event count + oldest timestamp). */
  getQueueSize(): Promise<QueueStatus>;

  /** Attempts to send all queued events. Returns counts of flushed + remaining. */
  flushQueue(): Promise<FlushResult>;

  // ── Test Mode ──────────────────────────────────────────────────────────

  /**
   * Toggles test mode at runtime. Test-mode events are tagged so the server
   * routes them to the TESTEVT# store, excluded from production analytics.
   */
  setTestMode(options: { enabled: boolean }): Promise<void>;

  // ── Listeners ──────────────────────────────────────────────────────────

  /** Fires when a deep link opens the app while it is already running. */
  addListener(
    eventName: "deepLink",
    listenerFunc: (event: { url: string }) => void,
  ): Promise<PluginListenerHandle>;

  /** Fires when the app moves between foreground and background. */
  addListener(
    eventName: "appStateChange",
    listenerFunc: (event: { isActive: boolean }) => void,
  ): Promise<PluginListenerHandle>;

  /** Fires when a new session starts. */
  addListener(
    eventName: "sessionStart",
    listenerFunc: (event: { sessionId: string }) => void,
  ): Promise<PluginListenerHandle>;

  /** Fires when the current session ends. */
  addListener(
    eventName: "sessionEnd",
    listenerFunc: (event: { sessionId: string; durationSeconds: number }) => void,
  ): Promise<PluginListenerHandle>;

  /** Removes all listeners registered by this plugin instance. */
  removeAllListeners(): Promise<void>;
}

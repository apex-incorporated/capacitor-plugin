/**
 * Public entry point for `@apex-inc/capacitor-plugin`.
 *
 * Registers the plugin with Capacitor's plugin registry and exports the
 * proxy. Consumers import like:
 *
 * ```ts
 * import { Apex } from "@apex-inc/capacitor-plugin";
 *
 * await Apex.initialize({ projectKey: "prj_..." });
 * await Apex.track({ type: "app_open" });
 * ```
 */

import { registerPlugin } from "@capacitor/core";
import type { ApexCapacitorPlugin } from "./definitions";

/**
 * Capacitor plugin proxy. In a native app, calls route through the bridge to
 * the iOS (Swift) or Android (Kotlin) implementation. In a web context
 * (browser or Capacitor PWA), the web fallback in `./web.ts` takes over.
 */
export const Apex: ApexCapacitorPlugin = registerPlugin<ApexCapacitorPlugin>(
  "ApexCapacitorPlugin",
  {
    web: () => import("./web").then((m) => new m.ApexCapacitorWeb()),
  },
);

// Re-export types so consumers can import them cleanly.
export * from "./definitions";

// Re-export core modules for advanced/test usage.
export { OfflineQueue, InMemoryStorage, IndexedDBStorage } from "./offline-queue";
export type { OfflineQueueStorage, OfflineQueueOptions, QueuedEvent } from "./offline-queue";
export { SessionManager } from "./session-manager";
export type { SessionManagerOptions, SessionSnapshot } from "./session-manager";
export { BatchSender } from "./batch-sender";
export type { BatchSenderOptions, FlushResult as BatchFlushResult } from "./batch-sender";
export { generateEventId, isValidEventId } from "./event-id";

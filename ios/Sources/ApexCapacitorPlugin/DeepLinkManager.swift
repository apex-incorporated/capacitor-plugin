//
//  DeepLinkManager.swift
//  Apex Capacitor Plugin
//
//  Captures the URL that opens the app (Universal Link or custom scheme).
//  Retains the cold-start URL so `getInitialDeepLink()` can return it after
//  JS is ready. Warm-start URLs are delivered via Capacitor's `deepLink`
//  notification bus.
//
//  Intentionally does no URL parsing — that's the server's job. This class
//  only cares about preserving + forwarding the URL string.
//

import Foundation

public final class DeepLinkManager {
    private var initialUrl: URL?
    private var warmHandler: ((URL) -> Void)?
    private let queue = DispatchQueue(label: "inc.apex.deep-link")

    public init() {}

    /// Called from the AppDelegate when the app launches from a Universal Link
    /// or custom URL scheme. Stored for retrieval via `consumeInitialUrl()`.
    public func setInitialUrl(_ url: URL) {
        queue.sync {
            if initialUrl == nil {
                initialUrl = url
            }
        }
    }

    /// Fetches and clears the cold-start URL. Returns nil if already consumed
    /// or if the app was launched without a link.
    public func consumeInitialUrl() -> URL? {
        return queue.sync { () -> URL? in
            let url = initialUrl
            initialUrl = nil
            return url
        }
    }

    /// Called from continue(userActivity:) or open(url:) when the app is
    /// already running. Dispatches to registered handler (typically the
    /// Capacitor plugin which forwards to JS listeners).
    public func deliverWarmLink(_ url: URL) {
        queue.sync { warmHandler?(url) }
    }

    /// Register the warm-link handler. Only one handler at a time — replacing
    /// overwrites the previous.
    public func setWarmLinkHandler(_ handler: @escaping (URL) -> Void) {
        queue.sync { warmHandler = handler }
    }

    /// Validates that a URL looks like a valid app deep link. Used to filter
    /// spurious launches (e.g. when the app is opened from Spotlight with no
    /// URL context).
    public static func isValidDeepLink(_ url: URL) -> Bool {
        guard let scheme = url.scheme, !scheme.isEmpty else { return false }
        // https and custom schemes are both valid. file:// is not a deep link.
        return scheme != "file"
    }
}

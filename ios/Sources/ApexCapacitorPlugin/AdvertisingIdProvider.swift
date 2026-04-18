//
//  AdvertisingIdProvider.swift
//  Apex Capacitor Plugin
//
//  Provides IDFA when ATT is authorized, falls back to IDFV (identifier for
//  vendor) when denied or not yet prompted. IDFA may return an all-zero UUID
//  ("00000000-0000-0000-0000-000000000000") when Limit Ad Tracking is on —
//  we detect that and substitute IDFV with an explicit fallback flag.
//

import Foundation
import AdSupport
#if canImport(UIKit)
import UIKit
#endif

public struct AdvertisingIdResult: Equatable {
    public let id: String?
    public let fallback: String?   // "idfv" when IDFA unavailable, nil when IDFA is fresh
}

private let zeroIdfa = "00000000-0000-0000-0000-000000000000"

public final class AdvertisingIdProvider {
    private let attManager: AttManager
    private let idfaProvider: () -> String?
    private let idfvProvider: () -> String?

    public init(
        attManager: AttManager = AttManager(),
        idfaProvider: @escaping () -> String? = AdvertisingIdProvider.defaultIdfaProvider,
        idfvProvider: @escaping () -> String? = AdvertisingIdProvider.defaultIdfvProvider
    ) {
        self.attManager = attManager
        self.idfaProvider = idfaProvider
        self.idfvProvider = idfvProvider
    }

    public func current() -> AdvertisingIdResult {
        let status = attManager.currentStatus()
        if status == .authorized {
            if let idfa = idfaProvider(), idfa != zeroIdfa {
                return AdvertisingIdResult(id: idfa, fallback: nil)
            }
        }
        // ATT denied / restricted / not-determined, OR IDFA returned zero-UUID.
        if let idfv = idfvProvider() {
            return AdvertisingIdResult(id: idfv, fallback: "idfv")
        }
        return AdvertisingIdResult(id: nil, fallback: nil)
    }

    // MARK: - Defaults

    public static var defaultIdfaProvider: () -> String? = {
        return ASIdentifierManager.shared().advertisingIdentifier.uuidString.lowercased()
    }

    public static var defaultIdfvProvider: () -> String? = {
        #if canImport(UIKit)
        return UIDevice.current.identifierForVendor?.uuidString.lowercased()
        #else
        return nil
        #endif
    }
}

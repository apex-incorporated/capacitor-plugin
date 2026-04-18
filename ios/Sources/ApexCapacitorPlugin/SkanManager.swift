//
//  SkanManager.swift
//  Apex Capacitor Plugin
//
//  Wraps SKAdNetwork conversion value updates.
//
//  - SKAN 3.0 (iOS 11.3-14.x): `SKAdNetwork.updateConversionValue(Int)` — fine value 0-63.
//  - SKAN 4.0 (iOS 16.1+): `SKAdNetwork.updatePostbackConversionValue(_:coarseValue:completionHandler:)`
//    — fine value 0-63 plus optional coarse value (`.low`, `.medium`, `.high`).
//
//  The class validates inputs (0-63 fine) and routes to the correct API
//  based on iOS availability and whether a coarse value is provided.
//

import Foundation
import StoreKit

public enum SkanCoarseValue: String {
    case low = "low"
    case medium = "medium"
    case high = "high"
}

public enum SkanError: Error, Equatable {
    case fineValueOutOfRange(Int)
}

public final class SkanManager {
    private let updater: SkanUpdaterProtocol

    public init(updater: SkanUpdaterProtocol = DefaultSkanUpdater()) {
        self.updater = updater
    }

    /// Validates `fineValue` is in 0...63. Throws on out-of-range.
    public static func validateFineValue(_ fineValue: Int) throws {
        if fineValue < 0 || fineValue > 63 {
            throw SkanError.fineValueOutOfRange(fineValue)
        }
    }

    /// Updates SKAN conversion value. Uses SKAN 4.0 postback API when a coarse
    /// value is supplied and runtime supports it; otherwise falls back to the
    /// legacy SKAN 3.0 `updateConversionValue`.
    public func update(
        fineValue: Int,
        coarseValue: SkanCoarseValue? = nil,
        completion: @escaping (Error?) -> Void
    ) {
        do {
            try SkanManager.validateFineValue(fineValue)
        } catch {
            completion(error)
            return
        }
        updater.updateConversionValue(fineValue: fineValue, coarseValue: coarseValue, completion: completion)
    }
}

public protocol SkanUpdaterProtocol {
    func updateConversionValue(
        fineValue: Int,
        coarseValue: SkanCoarseValue?,
        completion: @escaping (Error?) -> Void
    )
}

public final class DefaultSkanUpdater: SkanUpdaterProtocol {
    public init() {}

    public func updateConversionValue(
        fineValue: Int,
        coarseValue: SkanCoarseValue?,
        completion: @escaping (Error?) -> Void
    ) {
        if let coarse = coarseValue, #available(iOS 16.1, *) {
            let apiCoarse: SKAdNetwork.CoarseConversionValue
            switch coarse {
            case .low: apiCoarse = .low
            case .medium: apiCoarse = .medium
            case .high: apiCoarse = .high
            }
            SKAdNetwork.updatePostbackConversionValue(fineValue, coarseValue: apiCoarse) { error in
                completion(error)
            }
        } else if #available(iOS 15.4, *) {
            SKAdNetwork.updatePostbackConversionValue(fineValue) { error in
                completion(error)
            }
        } else {
            SKAdNetwork.updateConversionValue(fineValue)
            completion(nil)
        }
    }
}

//
//  AttManager.swift
//  Apex Capacitor Plugin
//
//  Wraps iOS App Tracking Transparency (ATT). Reports status and requests
//  authorization. Maps Apple's ATTrackingManager.AuthorizationStatus enum
//  to the stable string contract used by the TS interface.
//

import Foundation
import AppTrackingTransparency

public enum AttStatus: String {
    case authorized = "authorized"
    case denied = "denied"
    case restricted = "restricted"
    case notDetermined = "not-determined"

    /// Stable mapping from Apple's rawValue-less enum to our string contract.
    /// Apple's constants: notDetermined=0, restricted=1, denied=2, authorized=3.
    public static func from(authorizationRawValue: UInt) -> AttStatus {
        switch authorizationRawValue {
        case 0: return .notDetermined
        case 1: return .restricted
        case 2: return .denied
        case 3: return .authorized
        default: return .notDetermined
        }
    }
}

/// Thin wrapper around ATTrackingManager. The actual UI prompt can only be
/// driven from a real iOS runtime, so tests cover the enum mapping; the
/// live prompt is verified on-device.
public final class AttManager {
    private let tracker: AttTrackerProtocol

    public init(tracker: AttTrackerProtocol = DefaultAttTracker()) {
        self.tracker = tracker
    }

    /// Returns the current ATT status without presenting the prompt.
    public func currentStatus() -> AttStatus {
        return tracker.currentStatus()
    }

    /// Presents the ATT prompt (once per install) and completes with the
    /// resulting status.
    public func request(completion: @escaping (AttStatus) -> Void) {
        tracker.requestAuthorization { rawValue in
            completion(AttStatus.from(authorizationRawValue: rawValue))
        }
    }
}

/// Abstraction around ATTrackingManager so tests can inject fakes.
public protocol AttTrackerProtocol {
    func currentStatus() -> AttStatus
    func requestAuthorization(completion: @escaping (UInt) -> Void)
}

public final class DefaultAttTracker: AttTrackerProtocol {
    public init() {}

    public func currentStatus() -> AttStatus {
        if #available(iOS 14, *) {
            let raw = UInt(ATTrackingManager.trackingAuthorizationStatus.rawValue)
            return AttStatus.from(authorizationRawValue: raw)
        }
        return .authorized // Pre-iOS 14 has no ATT, tracking implicitly allowed.
    }

    public func requestAuthorization(completion: @escaping (UInt) -> Void) {
        if #available(iOS 14, *) {
            ATTrackingManager.requestTrackingAuthorization { status in
                completion(UInt(status.rawValue))
            }
        } else {
            completion(3) // authorized
        }
    }
}

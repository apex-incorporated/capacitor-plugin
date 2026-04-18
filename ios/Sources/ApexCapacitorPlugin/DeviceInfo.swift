//
//  DeviceInfo.swift
//  Apex Capacitor Plugin
//
//  Collects device metadata reported on every event and to `getDeviceInfo()`.
//  All values are pulled from UIDevice, Bundle, and Foundation — no PII,
//  no identifiers, just platform/os/model/app/timezone/locale.
//

import Foundation
#if canImport(UIKit)
import UIKit
#endif

public struct DeviceMetadata: Equatable {
    public let platform: String        // "ios"
    public let osVersion: String       // e.g. "17.4"
    public let model: String           // e.g. "iPhone15,2" (machine identifier)
    public let appVersion: String      // CFBundleShortVersionString
    public let bundleId: String        // CFBundleIdentifier
    public let timezone: String        // e.g. "America/New_York"
    public let locale: String          // e.g. "en-US"

    public init(
        platform: String,
        osVersion: String,
        model: String,
        appVersion: String,
        bundleId: String,
        timezone: String,
        locale: String
    ) {
        self.platform = platform
        self.osVersion = osVersion
        self.model = model
        self.appVersion = appVersion
        self.bundleId = bundleId
        self.timezone = timezone
        self.locale = locale
    }
}

public final class DeviceInfo {
    private let bundle: Bundle
    private let tzProvider: () -> String
    private let localeProvider: () -> String
    private let modelProvider: () -> String
    private let osVersionProvider: () -> String

    public init(
        bundle: Bundle = .main,
        tzProvider: @escaping () -> String = { TimeZone.current.identifier },
        localeProvider: @escaping () -> String = { Locale.current.identifier.replacingOccurrences(of: "_", with: "-") },
        modelProvider: @escaping () -> String = DeviceInfo.defaultModelProvider,
        osVersionProvider: @escaping () -> String = DeviceInfo.defaultOsVersionProvider
    ) {
        self.bundle = bundle
        self.tzProvider = tzProvider
        self.localeProvider = localeProvider
        self.modelProvider = modelProvider
        self.osVersionProvider = osVersionProvider
    }

    public func collect() -> DeviceMetadata {
        return DeviceMetadata(
            platform: "ios",
            osVersion: osVersionProvider(),
            model: modelProvider(),
            appVersion: appVersionFromBundle(),
            bundleId: bundle.bundleIdentifier ?? "",
            timezone: tzProvider(),
            locale: localeProvider()
        )
    }

    private func appVersionFromBundle() -> String {
        let short = bundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0.0"
        return short
    }

    // MARK: - Default providers

    public static var defaultModelProvider: () -> String = {
        #if targetEnvironment(simulator)
        return "iOSSimulator"
        #else
        var sysinfo = utsname()
        uname(&sysinfo)
        let mirror = Mirror(reflecting: sysinfo.machine)
        var identifier = ""
        for child in mirror.children {
            if let value = child.value as? Int8, value != 0 {
                identifier.append(Character(UnicodeScalar(UInt8(value))))
            }
        }
        return identifier.isEmpty ? "iPhone" : identifier
        #endif
    }

    public static var defaultOsVersionProvider: () -> String = {
        #if canImport(UIKit)
        return UIDevice.current.systemVersion
        #else
        return ProcessInfo.processInfo.operatingSystemVersionString
        #endif
    }
}

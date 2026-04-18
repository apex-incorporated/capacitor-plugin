//
//  DeviceInfoTests.swift
//

import XCTest
@testable import ApexCapacitorPlugin

final class DeviceInfoTests: XCTestCase {

    func testCollectReportsPlatformIos() {
        let info = DeviceInfo()
        let meta = info.collect()
        XCTAssertEqual(meta.platform, "ios")
    }

    func testCollectUsesInjectedTimezoneAndLocale() {
        let info = DeviceInfo(
            bundle: .main,
            tzProvider: { "America/New_York" },
            localeProvider: { "en-US" },
            modelProvider: { "iPhone15,2" },
            osVersionProvider: { "17.4" }
        )
        let meta = info.collect()
        XCTAssertEqual(meta.timezone, "America/New_York")
        XCTAssertEqual(meta.locale, "en-US")
        XCTAssertEqual(meta.model, "iPhone15,2")
        XCTAssertEqual(meta.osVersion, "17.4")
    }

    func testDeviceMetadataEquatable() {
        let a = DeviceMetadata(
            platform: "ios",
            osVersion: "17.4",
            model: "iPhone15,2",
            appVersion: "1.0.0",
            bundleId: "com.example.app",
            timezone: "UTC",
            locale: "en-US"
        )
        let b = DeviceMetadata(
            platform: "ios",
            osVersion: "17.4",
            model: "iPhone15,2",
            appVersion: "1.0.0",
            bundleId: "com.example.app",
            timezone: "UTC",
            locale: "en-US"
        )
        XCTAssertEqual(a, b)
    }
}

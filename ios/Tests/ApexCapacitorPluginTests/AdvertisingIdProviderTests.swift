//
//  AdvertisingIdProviderTests.swift
//

import XCTest
@testable import ApexCapacitorPlugin

final class AdvertisingIdProviderTests: XCTestCase {

    private func makeProvider(
        attStatus: AttStatus,
        idfa: String?,
        idfv: String?
    ) -> AdvertisingIdProvider {
        let tracker = FakeAttTracker(nextStatus: attStatus)
        let attManager = AttManager(tracker: tracker)
        return AdvertisingIdProvider(
            attManager: attManager,
            idfaProvider: { idfa },
            idfvProvider: { idfv }
        )
    }

    func testReturnsIdfaWhenAuthorizedAndNotZero() {
        let provider = makeProvider(
            attStatus: .authorized,
            idfa: "12345678-1234-4567-8901-123456789012",
            idfv: "vendor-id-unused"
        )
        let result = provider.current()
        XCTAssertEqual(result.id, "12345678-1234-4567-8901-123456789012")
        XCTAssertNil(result.fallback)
    }

    func testFallsBackToIdfvWhenDenied() {
        let provider = makeProvider(
            attStatus: .denied,
            idfa: "should-not-be-used",
            idfv: "vendor-abc-def"
        )
        let result = provider.current()
        XCTAssertEqual(result.id, "vendor-abc-def")
        XCTAssertEqual(result.fallback, "idfv")
    }

    func testFallsBackToIdfvWhenIdfaIsZero() {
        let provider = makeProvider(
            attStatus: .authorized,
            idfa: "00000000-0000-0000-0000-000000000000",
            idfv: "vendor-xyz"
        )
        let result = provider.current()
        XCTAssertEqual(result.id, "vendor-xyz")
        XCTAssertEqual(result.fallback, "idfv")
    }

    func testFallsBackToIdfvWhenNotDetermined() {
        let provider = makeProvider(
            attStatus: .notDetermined,
            idfa: "12345678-1234-4567-8901-123456789012",
            idfv: "vendor-not-yet"
        )
        let result = provider.current()
        XCTAssertEqual(result.id, "vendor-not-yet")
        XCTAssertEqual(result.fallback, "idfv")
    }

    func testReturnsNilWhenBothUnavailable() {
        let provider = makeProvider(attStatus: .denied, idfa: nil, idfv: nil)
        let result = provider.current()
        XCTAssertNil(result.id)
        XCTAssertNil(result.fallback)
    }
}

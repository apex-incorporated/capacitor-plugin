//
//  AttManagerTests.swift
//

import XCTest
@testable import ApexCapacitorPlugin

final class FakeAttTracker: AttTrackerProtocol {
    var nextStatus: AttStatus
    var requestedCount = 0

    init(nextStatus: AttStatus) {
        self.nextStatus = nextStatus
    }

    func currentStatus() -> AttStatus {
        return nextStatus
    }

    func requestAuthorization(completion: @escaping (UInt) -> Void) {
        requestedCount += 1
        let raw: UInt = {
            switch nextStatus {
            case .notDetermined: return 0
            case .restricted: return 1
            case .denied: return 2
            case .authorized: return 3
            }
        }()
        completion(raw)
    }
}

final class AttManagerTests: XCTestCase {

    func testMapsAllAuthorizationStatuses() {
        XCTAssertEqual(AttStatus.from(authorizationRawValue: 0), .notDetermined)
        XCTAssertEqual(AttStatus.from(authorizationRawValue: 1), .restricted)
        XCTAssertEqual(AttStatus.from(authorizationRawValue: 2), .denied)
        XCTAssertEqual(AttStatus.from(authorizationRawValue: 3), .authorized)
    }

    func testMapsUnknownStatusToNotDetermined() {
        XCTAssertEqual(AttStatus.from(authorizationRawValue: 99), .notDetermined)
    }

    func testCurrentStatusReturnsTrackerValue() {
        let tracker = FakeAttTracker(nextStatus: .denied)
        let manager = AttManager(tracker: tracker)
        XCTAssertEqual(manager.currentStatus(), .denied)
    }

    func testRequestReturnsAuthorized() {
        let tracker = FakeAttTracker(nextStatus: .authorized)
        let manager = AttManager(tracker: tracker)
        let expectation = XCTestExpectation(description: "request completes")
        manager.request { status in
            XCTAssertEqual(status, .authorized)
            expectation.fulfill()
        }
        wait(for: [expectation], timeout: 0.5)
        XCTAssertEqual(tracker.requestedCount, 1)
    }

    func testRequestReturnsDenied() {
        let tracker = FakeAttTracker(nextStatus: .denied)
        let manager = AttManager(tracker: tracker)
        let expectation = XCTestExpectation(description: "request completes")
        manager.request { status in
            XCTAssertEqual(status, .denied)
            expectation.fulfill()
        }
        wait(for: [expectation], timeout: 0.5)
    }

    func testAttStatusRawValueStrings() {
        XCTAssertEqual(AttStatus.authorized.rawValue, "authorized")
        XCTAssertEqual(AttStatus.denied.rawValue, "denied")
        XCTAssertEqual(AttStatus.restricted.rawValue, "restricted")
        XCTAssertEqual(AttStatus.notDetermined.rawValue, "not-determined")
    }
}

//
//  SessionManagerTests.swift
//

import XCTest
@testable import ApexCapacitorPlugin

final class SessionManagerTests: XCTestCase {

    func testEmitsSessionStartOnFirstActivity() {
        var starts: [String] = []
        let manager = NativeSessionManager(
            timeoutMinutes: 30,
            onStart: { snapshot in starts.append(snapshot.sessionId) }
        )
        _ = manager.recordActivity()
        XCTAssertEqual(starts.count, 1)
    }

    func testDoesNotEmitOnSubsequentActivity() {
        var starts = 0
        let manager = NativeSessionManager(
            timeoutMinutes: 30,
            onStart: { _ in starts += 1 }
        )
        _ = manager.recordActivity()
        _ = manager.recordActivity()
        _ = manager.recordActivity()
        XCTAssertEqual(starts, 1)
    }

    func testPreservesSessionId() {
        let manager = NativeSessionManager(timeoutMinutes: 30)
        let s1 = manager.recordActivity()
        let s2 = manager.recordActivity()
        XCTAssertEqual(s1.sessionId, s2.sessionId)
    }

    func testIncrementsEventCount() {
        let manager = NativeSessionManager(timeoutMinutes: 30)
        _ = manager.recordActivity()
        _ = manager.recordActivity()
        _ = manager.recordActivity()
        XCTAssertEqual(manager.getCurrent()?.eventCount, 3)
    }

    func testEndSessionClearsCurrent() {
        let manager = NativeSessionManager(timeoutMinutes: 30)
        _ = manager.recordActivity()
        XCTAssertNotNil(manager.getCurrent())
        manager.endSession()
        XCTAssertNil(manager.getCurrent())
    }

    func testEndSessionComputesDuration() {
        var ended: NativeSessionSnapshot?
        var mockClock: Date = Date()
        let manager = NativeSessionManager(
            timeoutMinutes: 30,
            clock: { mockClock },
            onEnd: { snapshot in ended = snapshot }
        )
        _ = manager.recordActivity()
        mockClock = mockClock.addingTimeInterval(15 * 60)
        manager.endSession()

        XCTAssertNotNil(ended)
        XCTAssertEqual(ended?.durationSeconds, 15 * 60)
    }

    func testForceStartEndsPrevious() {
        var startIds: [String] = []
        var endIds: [String] = []
        let manager = NativeSessionManager(
            timeoutMinutes: 30,
            onStart: { s in startIds.append(s.sessionId) },
            onEnd: { s in endIds.append(s.sessionId) }
        )

        _ = manager.recordActivity()
        let firstId = startIds.first!
        _ = manager.forceStart()

        XCTAssertEqual(endIds, [firstId])
        XCTAssertEqual(startIds.count, 2)
        XCTAssertNotEqual(startIds[0], startIds[1])
    }

    func testEndSessionNoOpWhenIdle() {
        var endCount = 0
        let manager = NativeSessionManager(
            timeoutMinutes: 30,
            onEnd: { _ in endCount += 1 }
        )
        manager.endSession()
        XCTAssertEqual(endCount, 0)
    }
}

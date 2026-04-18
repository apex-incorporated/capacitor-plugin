//
//  OfflineQueueTests.swift
//

import XCTest
@testable import ApexCapacitorPlugin

final class OfflineQueueTests: XCTestCase {

    private func makeQueue(maxSize: Int = 100) -> (NativeOfflineQueue, URL) {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("apex-queue-tests")
            .appendingPathComponent(UUID().uuidString)
        try? FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        let fileURL = tempDir.appendingPathComponent("events.json")
        let queue = NativeOfflineQueue(fileURL: fileURL, maxSize: maxSize)
        return (queue, fileURL)
    }

    private func makeEvent(id: String, type: String = "app_open") -> NativeQueuedEvent {
        return NativeQueuedEvent(
            id: id,
            payload: ["type": AnyCodable(type)],
            attempts: 0,
            enqueuedAt: Date()
        )
    }

    override func tearDownWithError() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("apex-queue-tests")
        try? FileManager.default.removeItem(at: root)
    }

    func testEnqueueAndSize() throws {
        let (queue, _) = makeQueue()
        try queue.enqueue(makeEvent(id: "1"))
        XCTAssertEqual(try queue.size(), 1)

        try queue.enqueue(makeEvent(id: "2"))
        XCTAssertEqual(try queue.size(), 2)
    }

    func testPeekReturnsInOrder() throws {
        let (queue, _) = makeQueue()
        try queue.enqueue(makeEvent(id: "a"))
        try queue.enqueue(makeEvent(id: "b"))
        try queue.enqueue(makeEvent(id: "c"))

        let peeked = try queue.peek(batchSize: 10)
        XCTAssertEqual(peeked.map { $0.id }, ["a", "b", "c"])
    }

    func testMarkSentRemovesById() throws {
        let (queue, _) = makeQueue()
        try queue.enqueue(makeEvent(id: "a"))
        try queue.enqueue(makeEvent(id: "b"))
        try queue.enqueue(makeEvent(id: "c"))

        try queue.markSent(ids: ["b"])
        let remaining = try queue.peek(batchSize: 10)
        XCTAssertEqual(remaining.map { $0.id }, ["a", "c"])
    }

    func testMarkFailedIncrementsAttempts() throws {
        let (queue, _) = makeQueue()
        try queue.enqueue(makeEvent(id: "a"))
        try queue.enqueue(makeEvent(id: "b"))

        try queue.markFailed(ids: ["a"])
        let peeked = try queue.peek(batchSize: 10)
        let a = peeked.first { $0.id == "a" }!
        let b = peeked.first { $0.id == "b" }!
        XCTAssertEqual(a.attempts, 1)
        XCTAssertEqual(b.attempts, 0)
    }

    func testMaxSizeEvictsOldest() throws {
        let (queue, _) = makeQueue(maxSize: 3)
        for id in ["a", "b", "c", "d", "e"] {
            try queue.enqueue(makeEvent(id: id))
        }
        let peeked = try queue.peek(batchSize: 10)
        XCTAssertEqual(peeked.map { $0.id }, ["c", "d", "e"])
    }

    func testOldestEventAtNilWhenEmpty() throws {
        let (queue, _) = makeQueue()
        XCTAssertNil(try queue.oldestEventAt())
    }

    func testOldestEventAtReturnsFirstEnqueued() throws {
        let (queue, _) = makeQueue()
        let event = makeEvent(id: "a")
        try queue.enqueue(event)
        let oldest = try queue.oldestEventAt()
        XCTAssertNotNil(oldest)
        XCTAssertEqual(oldest!.timeIntervalSince1970,
                       event.enqueuedAt.timeIntervalSince1970,
                       accuracy: 1.0)
    }

    func testClearEmpties() throws {
        let (queue, _) = makeQueue()
        try queue.enqueue(makeEvent(id: "a"))
        try queue.enqueue(makeEvent(id: "b"))
        XCTAssertEqual(try queue.size(), 2)
        try queue.clear()
        XCTAssertEqual(try queue.size(), 0)
    }

    func testPersistsAcrossReopens() throws {
        let (queue1, fileURL) = makeQueue()
        try queue1.enqueue(makeEvent(id: "a"))
        try queue1.enqueue(makeEvent(id: "b"))
        XCTAssertEqual(try queue1.size(), 2)

        // Reopen the same file with a fresh queue instance.
        let queue2 = NativeOfflineQueue(fileURL: fileURL)
        XCTAssertEqual(try queue2.size(), 2)
        let peeked = try queue2.peek(batchSize: 10)
        XCTAssertEqual(peeked.map { $0.id }, ["a", "b"])
    }

    func testEnqueueWithEmptyIdThrows() {
        let (queue, _) = makeQueue()
        let event = NativeQueuedEvent(
            id: "",
            payload: [:],
            attempts: 0,
            enqueuedAt: Date()
        )
        XCTAssertThrowsError(try queue.enqueue(event))
    }
}

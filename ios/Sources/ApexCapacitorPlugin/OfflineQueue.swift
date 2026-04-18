//
//  OfflineQueue.swift
//  Apex Capacitor Plugin
//
//  Durable event queue backed by a file inside the app container. Using
//  an append-only file on disk keeps things simple — events are small
//  JSON blobs, we never query by index, and Core Data overhead isn't
//  justified at the volumes we expect (single-digit events per session
//  typical, capped at `maxSize`).
//
//  Thread-safe via a serial dispatch queue. The JS-side queue is the
//  source of truth; this native queue exists so events survive
//  app termination on iOS 14+ where the JS queue would be lost.
//

import Foundation

public struct NativeQueuedEvent: Codable, Equatable {
    public let id: String
    public let payload: [String: AnyCodable]
    public var attempts: Int
    public let enqueuedAt: Date
}

public enum OfflineQueueError: Error {
    case missingId
    case encodingFailed
}

public final class NativeOfflineQueue {
    private let fileURL: URL
    private let maxSize: Int
    private let queue = DispatchQueue(label: "inc.apex.offline-queue")

    public init(fileURL: URL, maxSize: Int = 1000) {
        self.fileURL = fileURL
        self.maxSize = max(1, maxSize)
        ensureStorageDirectory()
    }

    public func enqueue(_ event: NativeQueuedEvent) throws {
        if event.id.isEmpty { throw OfflineQueueError.missingId }
        try queue.sync {
            var events = try readLocked()
            events.append(event)
            if events.count > maxSize {
                events.removeFirst(events.count - maxSize)
            }
            try writeLocked(events)
        }
    }

    public func peek(batchSize: Int) throws -> [NativeQueuedEvent] {
        if batchSize < 1 { return [] }
        return try queue.sync {
            let all = try readLocked()
            return Array(all.prefix(batchSize))
        }
    }

    public func markSent(ids: [String]) throws {
        if ids.isEmpty { return }
        try queue.sync {
            var events = try readLocked()
            let idSet = Set(ids)
            events.removeAll { idSet.contains($0.id) }
            try writeLocked(events)
        }
    }

    public func markFailed(ids: [String]) throws {
        if ids.isEmpty { return }
        try queue.sync {
            var events = try readLocked()
            let idSet = Set(ids)
            events = events.map { event in
                if idSet.contains(event.id) {
                    return NativeQueuedEvent(
                        id: event.id,
                        payload: event.payload,
                        attempts: event.attempts + 1,
                        enqueuedAt: event.enqueuedAt
                    )
                }
                return event
            }
            try writeLocked(events)
        }
    }

    public func size() throws -> Int {
        return try queue.sync {
            try readLocked().count
        }
    }

    public func oldestEventAt() throws -> Date? {
        return try queue.sync {
            let events = try readLocked()
            return events.first?.enqueuedAt
        }
    }

    public func clear() throws {
        try queue.sync {
            try writeLocked([])
        }
    }

    // MARK: - Private

    private func ensureStorageDirectory() {
        let dir = fileURL.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    private func readLocked() throws -> [NativeQueuedEvent] {
        guard FileManager.default.fileExists(atPath: fileURL.path) else { return [] }
        let data = try Data(contentsOf: fileURL)
        if data.isEmpty { return [] }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try decoder.decode([NativeQueuedEvent].self, from: data)
    }

    private func writeLocked(_ events: [NativeQueuedEvent]) throws {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        let data = try encoder.encode(events)
        try data.write(to: fileURL, options: .atomic)
    }
}

/// Minimal Codable wrapper for heterogeneous JSON values.
public struct AnyCodable: Codable, Equatable {
    public let value: Any

    public init(_ value: Any) {
        self.value = value
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self.value = NSNull()
        } else if let v = try? container.decode(Bool.self) {
            self.value = v
        } else if let v = try? container.decode(Int.self) {
            self.value = v
        } else if let v = try? container.decode(Double.self) {
            self.value = v
        } else if let v = try? container.decode(String.self) {
            self.value = v
        } else if let v = try? container.decode([AnyCodable].self) {
            self.value = v.map { $0.value }
        } else if let v = try? container.decode([String: AnyCodable].self) {
            self.value = v.mapValues { $0.value }
        } else {
            self.value = NSNull()
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch value {
        case is NSNull:
            try container.encodeNil()
        case let v as Bool:
            try container.encode(v)
        case let v as Int:
            try container.encode(v)
        case let v as Double:
            try container.encode(v)
        case let v as String:
            try container.encode(v)
        case let v as [Any]:
            try container.encode(v.map { AnyCodable($0) })
        case let v as [String: Any]:
            try container.encode(v.mapValues { AnyCodable($0) })
        default:
            try container.encodeNil()
        }
    }

    public static func == (lhs: AnyCodable, rhs: AnyCodable) -> Bool {
        // Best-effort equality for Codable containers. Used in tests only.
        let l = String(describing: lhs.value)
        let r = String(describing: rhs.value)
        return l == r
    }
}

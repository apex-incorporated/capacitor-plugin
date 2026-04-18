//
//  SessionManager.swift
//  Apex Capacitor Plugin
//
//  Native mirror of the TS SessionManager — starts on first activity, ends
//  after `timeoutMinutes` of inactivity. The JS bridge side also runs a
//  session manager; the native one handles background-state transitions
//  (which JS timers can't observe reliably) so sessions end cleanly when
//  the OS suspends the app.
//

import Foundation

public struct NativeSessionSnapshot: Equatable {
    public let sessionId: String
    public let startedAt: Date
    public var lastActivityAt: Date
    public var eventCount: Int
    public var endedAt: Date?
    public var durationSeconds: Int?
}

public final class NativeSessionManager {
    private let timeoutSeconds: TimeInterval
    private let clock: () -> Date
    private let onStart: ((NativeSessionSnapshot) -> Void)?
    private let onEnd: ((NativeSessionSnapshot) -> Void)?
    private var timer: Timer?
    private(set) public var current: NativeSessionSnapshot?
    private let queue = DispatchQueue(label: "inc.apex.session-manager")

    public init(
        timeoutMinutes: Int = 30,
        clock: @escaping () -> Date = { Date() },
        onStart: ((NativeSessionSnapshot) -> Void)? = nil,
        onEnd: ((NativeSessionSnapshot) -> Void)? = nil
    ) {
        self.timeoutSeconds = TimeInterval(timeoutMinutes * 60)
        self.clock = clock
        self.onStart = onStart
        self.onEnd = onEnd
    }

    public func recordActivity() -> NativeSessionSnapshot {
        return queue.sync { () -> NativeSessionSnapshot in
            let now = clock()
            if current == nil {
                let snapshot = NativeSessionSnapshot(
                    sessionId: UUID().uuidString.lowercased(),
                    startedAt: now,
                    lastActivityAt: now,
                    eventCount: 1,
                    endedAt: nil,
                    durationSeconds: nil
                )
                current = snapshot
                onStart?(snapshot)
            } else {
                var s = current!
                s.lastActivityAt = now
                s.eventCount += 1
                current = s
            }
            scheduleTimeoutLocked()
            return current!
        }
    }

    public func endSession() {
        queue.sync {
            endSessionLocked()
        }
    }

    public func forceStart() -> NativeSessionSnapshot {
        queue.sync {
            if current != nil {
                endSessionLocked()
            }
        }
        return recordActivity()
    }

    public func getCurrent() -> NativeSessionSnapshot? {
        return queue.sync { current }
    }

    // MARK: - Private

    private func scheduleTimeoutLocked() {
        timer?.invalidate()
        let timer = Timer.scheduledTimer(withTimeInterval: timeoutSeconds, repeats: false) { [weak self] _ in
            self?.queue.async {
                self?.endSessionLocked()
            }
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    private func endSessionLocked() {
        guard var snapshot = current else { return }
        timer?.invalidate()
        timer = nil

        let endAt = clock()
        snapshot.endedAt = endAt
        let duration = max(0, Int(endAt.timeIntervalSince(snapshot.startedAt)))
        snapshot.durationSeconds = duration
        onEnd?(snapshot)
        current = nil
    }
}

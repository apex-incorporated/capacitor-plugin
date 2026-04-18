//
//  ApexCapacitorPlugin.swift
//  Apex Capacitor Plugin
//
//  Main plugin class registered with Capacitor. Thin orchestration layer —
//  actual logic lives in the companion Manager/Provider classes so the
//  pure-Swift pieces remain testable without the Capacitor SDK loaded.
//
//  Methods must be @objc-annotated for Capacitor's ObjC bridge to expose
//  them to JS. CAPPluginCall is Capacitor's request/response wrapper.
//

import Foundation
import Capacitor

@objc(ApexCapacitorPlugin)
public class ApexCapacitorPlugin: CAPPlugin, CAPBridgedPlugin {

    // CAPBridgedPlugin metadata for Capacitor 6+ runtime registration.
    public let identifier = "ApexCapacitorPlugin"
    public let jsName = "ApexCapacitorPlugin"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "initialize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestTrackingAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getTrackingStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getAdvertisingId", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getInstallReferrer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getVisitorId", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVisitorId", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateConversionValue", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getInitialDeepLink", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getDeviceInfo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startSession", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endSession", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getCurrentSession", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "track", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getQueueSize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "flushQueue", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setTestMode", returnType: CAPPluginReturnPromise),
    ]

    // MARK: - Dependencies (lazy; constructed after initialize())

    private var attManager = AttManager()
    private var skanManager = SkanManager()
    private var deviceInfo = DeviceInfo()
    private var deepLinks = DeepLinkManager()
    private var adIds = AdvertisingIdProvider()
    private lazy var sessionManager: NativeSessionManager = {
        return NativeSessionManager(
            onStart: { [weak self] snapshot in
                self?.notifyListeners("sessionStart", data: ["sessionId": snapshot.sessionId])
            },
            onEnd: { [weak self] snapshot in
                self?.notifyListeners("sessionEnd", data: [
                    "sessionId": snapshot.sessionId,
                    "durationSeconds": snapshot.durationSeconds ?? 0
                ])
            }
        )
    }()

    private var offlineQueue: NativeOfflineQueue?
    private var visitorId: String = ""
    private var testMode = false
    private var debug = false

    public override func load() {
        let defaults = UserDefaults.standard
        visitorId = defaults.string(forKey: "apex.visitorId") ?? UUID().uuidString.lowercased()
        defaults.set(visitorId, forKey: "apex.visitorId")

        deepLinks.setWarmLinkHandler { [weak self] url in
            self?.notifyListeners("deepLink", data: ["url": url.absoluteString])
        }
    }

    // MARK: - Lifecycle

    @objc public func initialize(_ call: CAPPluginCall) {
        let projectKey = call.getString("projectKey") ?? ""
        if projectKey.isEmpty {
            call.reject("projectKey is required")
            return
        }
        testMode = call.getBool("testMode") ?? false
        debug = call.getBool("debug") ?? false
        let queueDir = FileManager.default
            .urls(for: .applicationSupportDirectory, in: .userDomainMask)
            .first!
            .appendingPathComponent("apex-capacitor")
        let queueFile = queueDir.appendingPathComponent("events.json")
        offlineQueue = NativeOfflineQueue(
            fileURL: queueFile,
            maxSize: call.getInt("offlineQueueMaxSize") ?? 1000
        )
        call.resolve()
    }

    // MARK: - ATT

    @objc public func requestTrackingAuthorization(_ call: CAPPluginCall) {
        attManager.request { status in
            call.resolve(["status": status.rawValue])
        }
    }

    @objc public func getTrackingStatus(_ call: CAPPluginCall) {
        call.resolve(["status": attManager.currentStatus().rawValue])
    }

    // MARK: - Identifiers

    @objc public func getAdvertisingId(_ call: CAPPluginCall) {
        let result = adIds.current()
        call.resolve([
            "id": result.id as Any,
            "fallback": result.fallback as Any
        ])
    }

    @objc public func getInstallReferrer(_ call: CAPPluginCall) {
        // iOS has no equivalent of Play Install Referrer.
        call.resolve(["referrer": NSNull()])
    }

    @objc public func getVisitorId(_ call: CAPPluginCall) {
        call.resolve(["visitorId": visitorId])
    }

    @objc public func setVisitorId(_ call: CAPPluginCall) {
        guard let id = call.getString("visitorId"), !id.isEmpty else {
            call.reject("visitorId is required")
            return
        }
        visitorId = id
        UserDefaults.standard.set(id, forKey: "apex.visitorId")
        call.resolve()
    }

    // MARK: - SKAN

    @objc public func updateConversionValue(_ call: CAPPluginCall) {
        let fineValue = call.getInt("fineValue") ?? 0
        var coarse: SkanCoarseValue? = nil
        if let raw = call.getString("coarseValue") {
            coarse = SkanCoarseValue(rawValue: raw)
        }
        skanManager.update(fineValue: fineValue, coarseValue: coarse) { error in
            if let error = error {
                call.reject("SKAN update failed: \(error.localizedDescription)")
            } else {
                call.resolve()
            }
        }
    }

    // MARK: - Deep Linking

    @objc public func getInitialDeepLink(_ call: CAPPluginCall) {
        if let url = deepLinks.consumeInitialUrl() {
            call.resolve(["url": url.absoluteString])
        } else {
            call.resolve(["url": NSNull()])
        }
    }

    // MARK: - Device Info

    @objc public func getDeviceInfo(_ call: CAPPluginCall) {
        let meta = deviceInfo.collect()
        call.resolve([
            "platform": meta.platform,
            "osVersion": meta.osVersion,
            "model": meta.model,
            "appVersion": meta.appVersion,
            "bundleId": meta.bundleId,
            "timezone": meta.timezone,
            "locale": meta.locale
        ])
    }

    // MARK: - Sessions

    @objc public func startSession(_ call: CAPPluginCall) {
        let snapshot = sessionManager.forceStart()
        call.resolve(["sessionId": snapshot.sessionId])
    }

    @objc public func endSession(_ call: CAPPluginCall) {
        sessionManager.endSession()
        call.resolve()
    }

    @objc public func getCurrentSession(_ call: CAPPluginCall) {
        let current = sessionManager.getCurrent()
        call.resolve([
            "sessionId": current?.sessionId ?? NSNull(),
            "startedAt": current?.startedAt.iso8601String ?? NSNull()
        ])
    }

    // MARK: - Events & Queue

    @objc public func track(_ call: CAPPluginCall) {
        guard let queue = offlineQueue else {
            call.reject("Plugin not initialized — call initialize() first")
            return
        }

        let id = call.getString("id") ?? UUID().uuidString.lowercased()
        let payloadDict = call.options.compactMapValues { $0 }
        var codablePayload: [String: AnyCodable] = [:]
        for (k, v) in payloadDict {
            codablePayload[k] = AnyCodable(v)
        }
        let event = NativeQueuedEvent(
            id: id,
            payload: codablePayload,
            attempts: 0,
            enqueuedAt: Date()
        )
        do {
            try queue.enqueue(event)
            call.resolve()
        } catch {
            call.reject("Failed to enqueue event: \(error.localizedDescription)")
        }
    }

    @objc public func getQueueSize(_ call: CAPPluginCall) {
        guard let queue = offlineQueue else {
            call.resolve(["count": 0, "oldestEventAt": NSNull()])
            return
        }
        do {
            let count = try queue.size()
            let oldest = try queue.oldestEventAt()?.iso8601String
            call.resolve([
                "count": count,
                "oldestEventAt": oldest ?? NSNull()
            ])
        } catch {
            call.reject("Failed to read queue: \(error.localizedDescription)")
        }
    }

    @objc public func flushQueue(_ call: CAPPluginCall) {
        // Flush is handled by the JS side through the same offline queue
        // protocol. Native queue is drained by the batch sender which runs
        // in JS. Here we just report no-op success.
        call.resolve(["flushed": 0, "remaining": (try? offlineQueue?.size()) ?? 0])
    }

    @objc public func setTestMode(_ call: CAPPluginCall) {
        testMode = call.getBool("enabled") ?? false
        call.resolve()
    }
}

// MARK: - Date ISO 8601 helper

private extension Date {
    var iso8601String: String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: self)
    }
}

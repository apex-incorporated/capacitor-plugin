//
//  DeepLinkManagerTests.swift
//

import XCTest
@testable import ApexCapacitorPlugin

final class DeepLinkManagerTests: XCTestCase {

    func testConsumeInitialUrlReturnsNilWhenNotSet() {
        let manager = DeepLinkManager()
        XCTAssertNil(manager.consumeInitialUrl())
    }

    func testConsumeInitialUrlReturnsStoredUrl() {
        let manager = DeepLinkManager()
        let url = URL(string: "https://links.apex.inc/abc123")!
        manager.setInitialUrl(url)
        XCTAssertEqual(manager.consumeInitialUrl(), url)
    }

    func testConsumeInitialUrlIsOneShot() {
        let manager = DeepLinkManager()
        manager.setInitialUrl(URL(string: "apexapp://home")!)
        _ = manager.consumeInitialUrl()
        XCTAssertNil(manager.consumeInitialUrl())
    }

    func testSetInitialUrlDoesNotOverwriteExisting() {
        let manager = DeepLinkManager()
        manager.setInitialUrl(URL(string: "apexapp://first")!)
        manager.setInitialUrl(URL(string: "apexapp://second")!)
        XCTAssertEqual(manager.consumeInitialUrl()?.absoluteString, "apexapp://first")
    }

    func testWarmLinkDispatchesToHandler() {
        var received: URL?
        let manager = DeepLinkManager()
        manager.setWarmLinkHandler { url in
            received = url
        }
        let url = URL(string: "https://links.apex.inc/xyz")!
        manager.deliverWarmLink(url)
        XCTAssertEqual(received, url)
    }

    func testWarmLinkReplacesHandler() {
        var first = 0
        var second = 0
        let manager = DeepLinkManager()
        manager.setWarmLinkHandler { _ in first += 1 }
        manager.setWarmLinkHandler { _ in second += 1 }
        manager.deliverWarmLink(URL(string: "apexapp://home")!)
        XCTAssertEqual(first, 0)
        XCTAssertEqual(second, 1)
    }

    func testIsValidDeepLinkAcceptsHttps() {
        XCTAssertTrue(DeepLinkManager.isValidDeepLink(URL(string: "https://links.apex.inc/abc")!))
    }

    func testIsValidDeepLinkAcceptsCustomScheme() {
        XCTAssertTrue(DeepLinkManager.isValidDeepLink(URL(string: "apexapp://home")!))
    }

    func testIsValidDeepLinkRejectsFileUrl() {
        XCTAssertFalse(DeepLinkManager.isValidDeepLink(URL(string: "file:///tmp/test")!))
    }
}

// swift-tools-version: 5.9
//
// This manifest builds the pure-logic portion of @apex-inc/capacitor-plugin
// for standalone test runs via `swift test`. The Capacitor-dependent plugin
// entry point (ApexCapacitorPlugin.swift) lives in a sibling folder and is
// compiled only through the CocoaPods build path (see .podspec) because it
// imports the Capacitor framework.
//
// Consumers installing the plugin in a Capacitor app get BOTH sources via
// `npx cap sync` + CocoaPods — this split is purely a testability concern.
//
import PackageDescription

let package = Package(
    name: "ApexCapacitorPlugin",
    platforms: [.iOS(.v14)],
    products: [
        .library(
            name: "ApexCapacitorPlugin",
            targets: ["ApexCapacitorPlugin"]
        ),
    ],
    targets: [
        .target(
            name: "ApexCapacitorPlugin",
            path: "Sources/ApexCapacitorPlugin"
        ),
        .testTarget(
            name: "ApexCapacitorPluginTests",
            dependencies: ["ApexCapacitorPlugin"],
            path: "Tests/ApexCapacitorPluginTests"
        ),
    ]
)

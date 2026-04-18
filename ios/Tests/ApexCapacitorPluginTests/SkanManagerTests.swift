//
//  SkanManagerTests.swift
//

import XCTest
@testable import ApexCapacitorPlugin

final class RecordingSkanUpdater: SkanUpdaterProtocol {
    struct Call: Equatable {
        let fineValue: Int
        let coarseValue: SkanCoarseValue?
    }
    var calls: [Call] = []
    var nextError: Error?

    func updateConversionValue(
        fineValue: Int,
        coarseValue: SkanCoarseValue?,
        completion: @escaping (Error?) -> Void
    ) {
        calls.append(Call(fineValue: fineValue, coarseValue: coarseValue))
        completion(nextError)
    }
}

final class SkanManagerTests: XCTestCase {
    func testValidateAcceptsZeroToSixtyThree() throws {
        XCTAssertNoThrow(try SkanManager.validateFineValue(0))
        XCTAssertNoThrow(try SkanManager.validateFineValue(1))
        XCTAssertNoThrow(try SkanManager.validateFineValue(32))
        XCTAssertNoThrow(try SkanManager.validateFineValue(63))
    }

    func testValidateRejectsOutOfRange() {
        XCTAssertThrowsError(try SkanManager.validateFineValue(-1))
        XCTAssertThrowsError(try SkanManager.validateFineValue(64))
        XCTAssertThrowsError(try SkanManager.validateFineValue(100))
    }

    func testUpdatePassesFineValueThrough() {
        let updater = RecordingSkanUpdater()
        let manager = SkanManager(updater: updater)

        let exp = expectation(description: "update completes")
        manager.update(fineValue: 42, coarseValue: nil) { error in
            XCTAssertNil(error)
            exp.fulfill()
        }
        wait(for: [exp], timeout: 0.5)

        XCTAssertEqual(updater.calls.count, 1)
        XCTAssertEqual(updater.calls[0].fineValue, 42)
        XCTAssertNil(updater.calls[0].coarseValue)
    }

    func testUpdateSupportsCoarseValue() {
        let updater = RecordingSkanUpdater()
        let manager = SkanManager(updater: updater)

        let exp = expectation(description: "update completes")
        manager.update(fineValue: 10, coarseValue: .medium) { _ in exp.fulfill() }
        wait(for: [exp], timeout: 0.5)

        XCTAssertEqual(updater.calls[0].coarseValue, .medium)
    }

    func testUpdateRejectsOutOfRangeFineValue() {
        let updater = RecordingSkanUpdater()
        let manager = SkanManager(updater: updater)

        let exp = expectation(description: "update rejected")
        manager.update(fineValue: 200) { error in
            XCTAssertNotNil(error)
            if let skanError = error as? SkanError {
                XCTAssertEqual(skanError, .fineValueOutOfRange(200))
            } else {
                XCTFail("Expected SkanError")
            }
            exp.fulfill()
        }
        wait(for: [exp], timeout: 0.5)

        XCTAssertTrue(updater.calls.isEmpty, "Updater should not be called when validation fails")
    }

    func testCoarseValueRawStrings() {
        XCTAssertEqual(SkanCoarseValue.low.rawValue, "low")
        XCTAssertEqual(SkanCoarseValue.medium.rawValue, "medium")
        XCTAssertEqual(SkanCoarseValue.high.rawValue, "high")
    }
}

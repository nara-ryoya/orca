import CoreGraphics
@testable import OrcaComputerUseMacOSCore
import XCTest

final class DesktopVoiceCommandTests: XCTestCase {
    func testOnlyStopCanActOnAnInterimTranscript() {
        for phrase in ["メモを開いて", "新規メモ", "明日の予定と入力して", "三番を押して", "下にスクロールして", "貼り付けて"] {
            switch DesktopVoiceCommand.parse(phrase, partial: true) {
            case nil, .point: continue
            default: XCTFail(phrase)
            }
        }
        XCTAssertEqual(DesktopVoiceCommand.parse("止めて。", partial: true), .stop)
        XCTAssertEqual(DesktopVoiceCommand.parse("メモを開いて"), .launch("com.apple.Notes"))
        XCTAssertEqual(DesktopVoiceCommand.parse("明日の予定と入力して。"), .enter("明日の予定"))
        XCTAssertNil(DesktopVoiceCommand.parse("と入力して"))
        XCTAssertNil(DesktopVoiceCommand.parse("/tmp/Example.appを起動して"))
    }

    func testSpokenNumberCannotRetargetAfterReorderOrChange() {
        let rect = CGRect(x: 20, y: 10, width: 80, height: 30)
        let first = VoiceControl(id: 7, label: "編集", frame: rect)
        let second = VoiceControl(id: 11, label: "編集", frame: rect.offsetBy(dx: 0, dy: 50))
        let changed = VoiceControl(id: 11, label: "送信", frame: second.frame)
        func match(_ query: String, _ visible: [VoiceControl]) -> VoiceControl? {
            VoiceControl.match(query, in: visible, pointer: .zero, anchor: first, previous: nil, numbered: [first, second])
        }
        XCTAssertNil(match("編集", [first, second]))
        XCTAssertEqual(match("二番", [second, first]), second)
        XCTAssertEqual(match("その下", [first, second]), second)
        XCTAssertNil(match("2番", [first, changed]))
        XCTAssertTrue(changed.requiresManualAction)
    }
}

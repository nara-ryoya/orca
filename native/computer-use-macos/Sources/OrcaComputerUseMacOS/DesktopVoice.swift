import AppKit
import AVFoundation
import OrcaComputerUseMacOSCore

// The main thread owns the panels. All AX reads, pins and actions run on one queue.
private final class DesktopSession: @unchecked Sendable {
    let queue = DispatchQueue(label: "orca.desktop-voice")
    private let provider = Provider()
    private var last: Snapshot?
    private var pinned: Snapshot?
    private var speaking = false
    private var anchor: VoiceControl?
    private var previous: VoiceControl?
    private var numbered = [VoiceControl]()
    private var markers = [CGRect]()
    private var transcript = ""
    private var lastVoice = Date()

    private func show(_ message: String, marks: [CGRect] = [], numbers: Bool = false) {
        markers = marks
        if !numbers { numbered = [] }
        let app = last?.app.name ?? "Orca"
        let line = transcript
        DispatchQueue.main.async {
            VoiceHUD.shared.display(app: app, transcript: line, status: message, marks: marks, numbered: numbers)
        }
    }

    func poll() {
        if Date().timeIntervalSince(lastVoice) > 180 { exit(0) }
        let current = try? provider.voiceSnapshot()
        let changed = current?.app.pid != last?.app.pid || current?.windowId != last?.windowId
        last = current
        if changed {
            anchor = nil
            previous = nil
            transcript = ""
            show(current == nil ? "アプリのウィンドウを選んでください" : "「番号を見せて」で操作できる項目を表示")
        } else if !markers.isEmpty, let current {
            let visible = controls(current)
            if !numbered.isEmpty ? !numbered.allSatisfy(visible.contains) : !visible.contains(where: { $0.frame == markers.first }) {
                show("画面が変わりました。もう一度指定してください")
            }
        }
    }

    private func controls(_ snapshot: Snapshot) -> [VoiceControl] {
        let bounds = snapshot.windowBounds
        return snapshot.elementOrder.compactMap { id in
            guard let record = snapshot.elements[id], record.actions.contains("AXPress"),
                  !record.disabled, let local = record.localFrame, !local.isEmpty,
                  !record.voiceLabel.isEmpty, !["AXTextArea", "AXTextField", "AXSecureTextField"].contains(record.voiceRole)
            else { return nil }
            let rect = local.offsetBy(dx: bounds.minX, dy: bounds.minY)
            guard bounds.contains(CGPoint(x: rect.midX, y: rect.midY)) else { return nil }
            return VoiceControl(id: id, label: record.voiceLabel, frame: rect)
        }
    }

    func receive(_ event: VoiceEvent) {
        if event.type == "idle" {
            speaking = false
            pinned = nil
            return
        }
        if !speaking {
            speaking = true
            pinned = last
        }
        lastVoice = Date()
        guard event.type != "pending" else { return }
        let partial = event.type == "partial"
        defer {
            if !partial {
                speaking = false
                pinned = nil
            }
        }
        transcript = event.text
        guard let command = DesktopVoiceCommand.parse(event.text, partial: partial) else {
            if !partial { show("もう一度、操作を話してください") }
            return
        }
        if command == .stop { exit(0) }
        if case let .launch(query) = command {
            do {
                try provider.openVoiceApp(query)
                show("アプリを開きます")
            } catch { show("アプリを開けませんでした") }
            return
        }
        if !partial { poll() }
        guard let snapshot = last, let pinned, snapshot.app.pid == pinned.app.pid,
              snapshot.windowId == pinned.windowId else {
            if !partial { show("操作するウィンドウを選んで、もう一度話してください") }
            return
        }
        let items = controls(snapshot)
        var target: Int?
        var result = "操作しました"
        switch command {
        case .overview:
            let names = items.prefix(5).map(\.label).joined(separator: "、")
            show([snapshot.windowTitle, names].filter { !$0.isEmpty }.joined(separator: "  ·  "))
            return
        case .numbers:
            numbered = Array(items.filter { !$0.requiresManualAction }.prefix(40))
            show(numbered.isEmpty ? "操作できる項目がありません" : "「3番を押して」のように指定してください",
                 marks: numbered.map(\.frame), numbers: true)
            return
        case let .press(query), let .point(query):
            let pointer = CGEvent(source: nil)?.location ?? .zero
            guard let hit = VoiceControl.match(query, in: items, pointer: pointer, anchor: anchor,
                                               previous: previous, numbered: numbered) else {
                if !partial { show("項目を特定できません。「番号を見せて」と話してください") }
                return
            }
            if !partial, anchor != hit {
                previous = anchor
                anchor = hit
            }
            if case .point = command {
                if partial && !numbered.isEmpty { return }
                show(hit.label, marks: [hit.frame])
                return
            }
            guard !hit.requiresManualAction, controls(pinned).contains(hit),
                  let before = pinned.elements[hit.id], let now = snapshot.elements[hit.id],
                  CFEqual(before.element, now.element) else {
                show("この項目は手動で操作してください", marks: [hit.frame])
                return
            }
            target = hit.id
            result = hit.label
        case .enter, .key, .finder:
            let before = pinned.focusedElementId.flatMap { pinned.elements[$0] }
            let now = snapshot.focusedElementId.flatMap { snapshot.elements[$0] }
            guard pinned.focusedElementId == snapshot.focusedElementId,
                  before.map({ old in now.map { CFEqual(old.element, $0.element) } ?? false }) ?? (now == nil) else {
                show("入力先が変わりました。もう一度話してください")
                return
            }
        default:
            break
        }
        do {
            try provider.performVoice(command, snapshot: snapshot, target: target)
            show(result)
        } catch {
            show("この操作は手動で行ってください")
        }
    }
}

private struct VoiceEvent: Decodable, Sendable {
    let type: String
    let text: String
}

// Opening a Bluetooth mic can change the route immediately after start().
// Core Audio stops the engine in that case, without stopping the app.
@MainActor
private final class DesktopMicrophone {
    private let engine = AVAudioEngine()
    private var tapped = false
    private var attempts = 0

    func ensureRunning() {
        if engine.isRunning {
            attempts = 0
            return
        }
        guard attempts < 5, !SessionLockProbe.isLocked() else { exit(72) }
        attempts += 1
        let input = engine.inputNode
        if tapped {
            input.removeTap(onBus: 0)
            tapped = false
        }
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0, format.sampleRate > 0, format.commonFormat == .pcmFormatFloat32 else { return }
        input.installTap(onBus: 0, bufferSize: 2048, format: nil) { @Sendable buffer, _ in
            guard let channel = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
            let count = Int(buffer.frameLength)
            let samples: Data
            if buffer.stride == 1 {
                samples = Data(bytes: channel, count: count * MemoryLayout<Float>.size)
            } else {
                let mono = (0..<count).map { channel[$0 * buffer.stride] }
                samples = mono.withUnsafeBytes { Data($0) }
            }
            let line = "\(Int(buffer.format.sampleRate)) \(samples.base64EncodedString())\n"
            do { try FileHandle.standardOutput.write(contentsOf: Data(line.utf8)) } catch { exit(0) }
        }
        tapped = true
        do { try engine.start() } catch { engine.stop() }
    }
}

@MainActor
private func listen() {
    let session = DesktopSession()
    let microphone = DesktopMicrophone()
    microphone.ensureRunning()
    let audioTimer = Timer.scheduledTimer(withTimeInterval: 0.75, repeats: true) { @Sendable _ in
        Task { @MainActor in microphone.ensureRunning() }
    }
    VoiceHUD.shared.display(app: "Orca", transcript: "", status: "音声操作を開始しました", marks: [], numbered: false)
    let timer = DispatchSource.makeTimerSource(queue: session.queue)
    timer.schedule(deadline: .now(), repeating: .milliseconds(900), leeway: .milliseconds(120))
    // A non-Sendable dispatch handler inherits listen()'s MainActor isolation
    // and traps on the first tick of the AX queue.
    timer.setEventHandler { @Sendable in session.poll() }
    timer.resume()
    DispatchQueue.global().async {
        while let line = readLine() {
            guard let event = try? JSONDecoder().decode(VoiceEvent.self, from: Data(line.utf8)) else { continue }
            if DesktopVoiceCommand.parse(event.text, partial: true) == .stop { exit(0) }
            session.queue.async { session.receive(event) }
        }
        exit(0)
    }
    withExtendedLifetime((timer, audioTimer)) { NSApp.run() }
}

private func voiceAccessibilityGranted() -> Bool {
    PermissionTrustSettling.settle(probe: { AXIsProcessTrusted() }).settled
}

func printVoicePermissionStatus() {
    let mic = AVCaptureDevice.authorizationStatus(for: .audio)
    let status = mic == .authorized ? "granted" : mic == .notDetermined ? "not-requested" : "denied"
    print("accessibility=\(voiceAccessibilityGranted()) microphone=\(status)")
}

// Show the actual signed helper the user needs to grant, even when macOS
// suppresses repeated privacy prompts. A permission change never starts capture.
@MainActor
private func explainVoicePermission(accessibility: Bool) -> Never {
    guard !SessionLockProbe.isLocked() else { exit(0) }
    let name = Bundle.main.bundleURL.deletingPathExtension().lastPathComponent
    let permission = accessibility ? "アクセシビリティ" : "マイク"
    let pane = accessibility ? "Accessibility" : "Microphone"
    let alert = NSAlert()
    alert.messageText = "音声操作には「\(permission)」の許可が必要です"
    alert.informativeText = "システム設定で「\(name)」をオンにしてください。"
        + (accessibility ? "一覧にない場合は、Finderで選択したアプリを一覧にドラッグしてください。" : "")
        + "\n\n設定後、Control + Option + Space をもう一度押してください。"
    alert.addButton(withTitle: "設定を開く")
    alert.addButton(withTitle: "キャンセル")
    alert.window.level = .floating
    NSApp.activate(ignoringOtherApps: true)
    if alert.runModal() == .alertFirstButtonReturn, !SessionLockProbe.isLocked(),
       let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_\(pane)") {
        if accessibility {
            NSWorkspace.shared.activateFileViewerSelecting([Bundle.main.bundleURL])
        }
        NSWorkspace.shared.open(url)
    }
    exit(0)
}

@MainActor
func runDesktopVoice() {
    _ = NSApplication.shared
    NSApp.setActivationPolicy(.accessory)
    guard !SessionLockProbe.isLocked() else { exit(0) }
    guard voiceAccessibilityGranted() else { explainVoicePermission(accessibility: true) }
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: listen()
    case .notDetermined:
        AVCaptureDevice.requestAccess(for: .audio) { @Sendable allowed in
            DispatchQueue.main.async {
                guard allowed else { explainVoicePermission(accessibility: false) }
                listen()
            }
        }
        RunLoop.main.run()
    default: explainVoicePermission(accessibility: false)
    }
}

import AppKit

@MainActor
final class VoiceHUD {
    static let shared = VoiceHUD()
    private let bar = panel()
    private var hints: [NSPanel] = []

    private static func panel() -> NSPanel {
        let window = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel],
                             backing: .buffered, defer: false)
        window.level = .floating
        window.isOpaque = false
        window.backgroundColor = .clear
        window.ignoresMouseEvents = true
        window.hidesOnDeactivate = false
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        window.sharingType = .none
        return window
    }

    private func label(_ string: String, font: NSFont, color: NSColor, frame: CGRect) -> NSTextField {
        let field = NSTextField(labelWithString: string)
        field.frame = frame
        field.font = font
        field.textColor = color
        field.lineBreakMode = .byTruncatingTail
        return field
    }

    func display(app: String, transcript: String, status: String, marks: [CGRect], numbered: Bool) {
        guard let primary = NSScreen.screens.first else { return }
        let accent = NSColor(calibratedRed: 0.32, green: 0.94, blue: 0.83, alpha: 1)
        let cursor = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { $0.frame.contains(cursor) } ?? primary
        let area = screen.visibleFrame
        let width = min(520, area.width - 24)
        let bounds = CGRect(x: area.midX - width / 2, y: area.minY + 24, width: width, height: 86)
        let box = NSView(frame: CGRect(origin: .zero, size: bounds.size))
        box.wantsLayer = true
        box.layer?.cornerRadius = 18
        box.layer?.backgroundColor = NSColor(calibratedWhite: 0.09, alpha: 0.96).cgColor
        box.addSubview(label("●  ORCA    /    \(app)", font: .systemFont(ofSize: 12, weight: .semibold),
                             color: accent, frame: CGRect(x: 18, y: 57, width: width - 210, height: 17)))
        box.addSubview(label("⌃⌥Space  または「止めて」", font: .systemFont(ofSize: 12),
                             color: .lightGray, frame: CGRect(x: width - 188, y: 57, width: 180, height: 17)))
        box.addSubview(label(transcript.isEmpty ? "聞いています" : transcript, font: .systemFont(ofSize: 17, weight: .medium),
                             color: .white, frame: CGRect(x: 18, y: 31, width: width - 36, height: 23)))
        box.addSubview(label(status, font: .systemFont(ofSize: 13), color: .lightGray,
                             frame: CGRect(x: 18, y: 10, width: width - 36, height: 19)))
        bar.contentView = box
        bar.setFrame(bounds, display: true)
        bar.orderFrontRegardless()
        for hint in hints { hint.orderOut(nil) }
        for (index, mark) in marks.enumerated() {
            if hints.count <= index { hints.append(Self.panel()) }
            let hint = hints[index]
            let rect = CGRect(x: mark.minX, y: primary.frame.maxY - mark.maxY, width: mark.width, height: mark.height)
            let frame = numbered ? CGRect(x: rect.minX, y: rect.midY - 10, width: 26, height: 20) : rect.insetBy(dx: -3, dy: -3)
            let outline = NSView(frame: CGRect(origin: .zero, size: frame.size))
            outline.wantsLayer = true
            outline.layer?.cornerRadius = 7
            outline.layer?.borderColor = accent.cgColor
            outline.layer?.borderWidth = 3
            outline.layer?.backgroundColor = accent.withAlphaComponent(numbered ? 1 : 0.12).cgColor
            if numbered {
                let number = label(String(index + 1), font: .monospacedDigitSystemFont(ofSize: 13, weight: .bold),
                                   color: .black, frame: outline.bounds.offsetBy(dx: 0, dy: -1))
                number.alignment = .center
                outline.addSubview(number)
            }
            hint.contentView = outline
            hint.setFrame(frame, display: true)
            hint.orderFrontRegardless()
        }
    }
}

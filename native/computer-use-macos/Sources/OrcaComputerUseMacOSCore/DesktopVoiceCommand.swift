import CoreGraphics
import Foundation

public enum DesktopVoiceCommand: Equatable, Sendable {
    case stop, overview, numbers, newNote
    case finder(String), launch(String), press(String), point(String), enter(String), key(String), scroll(String)

    public static func normalized(_ label: String) -> String {
        label.precomposedStringWithCompatibilityMapping.lowercased()
            .filter { !$0.isWhitespace && !"、。,.!?「」『』".contains($0) }
    }

    private static let apps = [
        "ファインダー": "com.apple.finder", "ハインダー": "com.apple.finder", "finder": "com.apple.finder",
        "メモ": "com.apple.Notes", "ノート": "com.apple.Notes",
        "時計": "com.apple.clock", "カレンダー": "com.apple.iCal",
        "プレビュー": "com.apple.Preview", "テキストエディット": "com.apple.TextEdit",
        "サファリ": "com.apple.Safari", "safari": "com.apple.Safari",
        "クローム": "com.google.Chrome", "chrome": "com.google.Chrome",
        "電卓": "com.apple.calculator", "計算機": "com.apple.calculator",
        "スラック": "com.tinyspeck.slackmacgap", "メール": "com.apple.mail",
        "リマインダー": "com.apple.reminders", "ミュージック": "com.apple.Music",
        "写真": "com.apple.Photos", "オルカ": "Orca"
    ]

    private static let finderKeys = [
        "ダウンロード": "cmd+option+l", "デスクトップ": "cmd+shift+d",
        "アプリケーション": "cmd+shift+a", "書類": "cmd+shift+o",
        "ホーム": "cmd+shift+h", "ユーティリティ": "cmd+shift+u"
    ]

    private static let keys = [
        "コピーして": "cmd+c", "コピー": "cmd+c", "貼り付けて": "cmd+v", "ペーストして": "cmd+v",
        "すべて選択して": "cmd+a", "全て選択して": "cmd+a", "すべて選択": "cmd+a", "全て選択": "cmd+a", "全部選んで": "cmd+a",
        "検索して": "cmd+f", "検索を開いて": "cmd+f", "新しいタブ": "cmd+t",
        "次のタブ": "ctrl+tab", "前のタブ": "ctrl+shift+tab",
        "新しいウィンドウ": "cmd+n",
        "戻って": "cmd+[", "進んで": "cmd+]", "元に戻して": "cmd+z",
        "拡大して": "cmd+=", "縮小して": "cmd+-", "上のフォルダへ": "cmd+up",
        "キャンセル": "escape", "次の項目": "tab", "前の項目": "shift+tab",
        "一番上へ": "cmd+up", "一番下へ": "cmd+down"
    ]

    public static func parse(_ transcript: String, partial: Bool = false) -> Self? {
        var raw = transcript.trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: "。.!！、,？?")))
        for ending in ["ください", "下さい"] where raw.hasSuffix(ending) {
            raw.removeLast(ending.count)
        }
        let phrase = normalized(raw)
        guard !phrase.isEmpty else { return nil }
        if ["ストップ", "止めて", "とめて", "停止", "音声操作を終了", "待って"].contains(phrase) {
            return .stop
        }
        for ending in ["と入力して", "を入力して", "と入力", "を入力", "と書いて"] where raw.hasSuffix(ending) {
            let text = raw.dropLast(ending.count).trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: "「」『』、,")))
            guard !partial, !text.isEmpty, text.count <= 500, text.rangeOfCharacter(from: .controlCharacters) == nil else { return nil }
            return .enter(text)
        }
        if ["新規メモ", "新しいメモ", "新しいメモを作って", "メモを作って"].contains(phrase) {
            return partial ? nil : .newNote
        }
        if let key = keys[phrase] { return partial ? nil : .key(key) }
        if ["何が見える", "今何が見える", "今どこ", "この画面を説明して", "ここはどこ"].contains(phrase) {
            return partial ? nil : .overview
        }
        if ["番号", "番号を表示", "番号をつけて", "番号を見せて"].contains(phrase) {
            return partial ? nil : .numbers
        }
        for (word, direction) in [("上", "up"), ("下", "down"), ("左", "left"), ("右", "right")] {
            if [word, word + "へ", word + "に", word + "スクロール", word + "にスクロール", word + "へスクロール"].contains(phrase.replacingOccurrences(of: "スクロールして", with: "スクロール")) {
                return partial ? nil : .scroll(direction)
            }
        }
        for suffix in ["に切り替えて", "に切り替え", "を起動して", "を起動", "を開いて", "開いて", "をひらいて"] where phrase.hasSuffix(suffix) {
            let name = String(phrase.dropLast(suffix.count))
            guard !name.isEmpty else { return nil }
            if let key = finderKeys[name] { return partial ? nil : .finder(key) }
            if let app = apps[name] { return partial ? nil : .launch(app) }
            if suffix.contains("切り替") || suffix.contains("起動") {
                guard !partial, !name.contains("/"), !name.contains(":"), name.count < 60 else { return nil }
                return .launch(name)
            }
        }
        for suffix in ["クリックして", "クリック", "押して", "おして", "開いて", "ひらいて", "タップして", "を指して", "はどこ", "を見せて", "を選んで"] where phrase.hasSuffix(suffix) {
            var label = String(phrase.dropLast(suffix.count))
            if label.hasSuffix("を") { label.removeLast() }
            if label.hasSuffix("ボタン") { label.removeLast(3) }
            if label.hasSuffix("の"), label.count > 1, !["その", "さっきの", "前の"].contains(label) { label.removeLast() }
            guard !label.isEmpty else { return nil }
            return partial || suffix.hasPrefix("を") || suffix == "はどこ" ? .point(label) : .press(label)
        }
        if phrase.hasSuffix("番") || ["これ", "それ", "その下", "その上", "その左", "その右", "さっきの"].contains(phrase) || partial {
            return .point(phrase)
        }
        return nil
    }
}

public struct VoiceControl: Equatable, Sendable {
    public let id: Int
    public let label: String
    public let frame: CGRect

    public init(id: Int, label: String, frame: CGRect) {
        self.id = id
        self.label = label
        self.frame = frame
    }

    public var requiresManualAction: Bool {
        let name = DesktopVoiceCommand.normalized(label)
        let blocked = ["送信", "送る", "送って", "転送", "予約送信", "返信", "配信", "シェア", "ポスト", "投稿", "公開", "購入", "支払", "決済", "削除", "消去", "ゴミ箱", "実行",
                       "許可", "承認", "同意", "確定", "注文", "パスワード", "ログイン", "共有", "閉じる", "終了",
                       "send", "submit", "forward", "reply", "return", "enter", "post", "publish", "share", "buy", "pay", "delete", "remove", "trash",
                       "erase", "confirm", "allow", "approve", "password", "signin", "close", "run", "quit"]
        return name.isEmpty || blocked.contains(where: name.contains)
    }

    private static let spokenNumbers: [String: Int] = {
        let formatter = NumberFormatter()
        formatter.locale = Locale(identifier: "ja_JP")
        formatter.numberStyle = .spellOut
        var names = [String: Int]()
        for n in 1...40 {
            if let name = formatter.string(from: NSNumber(value: n)) { names[name] = n }
        }
        return names
    }()

    public static func match(_ query: String, in items: [Self], pointer: CGPoint, anchor: Self?, previous: Self?, numbered: [Self]) -> Self? {
        if query == "これ" || query == "ここ" {
            return items.filter { $0.frame.contains(pointer) }.min {
                $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height
            }
        }
        if query.hasSuffix("番") {
            let index = String(query.dropLast())
            guard let n = Int(index) ?? spokenNumbers[index], n > 0, n <= numbered.count else { return nil }
            return items.first { $0 == numbered[n - 1] }
        }
        if query == "さっきの" || query == "前の" { return items.first { $0 == (previous ?? anchor) } }
        if query == "それ" || query == "そこ" { return items.first { $0 == anchor } }
        if ["その上", "その下", "その左", "その右"].contains(query) {
            guard let origin = items.first(where: { $0 == anchor }) else { return nil }
            let horizontal = query == "その左" || query == "その右"
            let sign: CGFloat = query == "その上" || query == "その左" ? -1 : 1
            return items.compactMap { other -> (Self, CGFloat)? in
                let dx = other.frame.midX - origin.frame.midX
                let dy = other.frame.midY - origin.frame.midY
                let forward = sign * (horizontal ? dx : dy)
                let offset = abs(horizontal ? dy : dx)
                guard forward > 1, offset <= max(30, forward) else { return nil }
                return (other, forward + 3 * offset)
            }.min { $0.1 < $1.1 }?.0
        }
        let exact = items.filter { DesktopVoiceCommand.normalized($0.label) == query }
        if !exact.isEmpty { return exact.count == 1 ? exact[0] : nil }
        guard query.count >= 2 else { return nil }
        let matches = items.filter { DesktopVoiceCommand.normalized($0.label).contains(query) }
        return matches.count == 1 ? matches[0] : nil
    }
}

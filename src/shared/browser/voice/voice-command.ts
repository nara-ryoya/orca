export const VOICE_REQUEST = 'browser:voice-command'
export const VOICE_RESPONSE = 'browser:voice-result'

export type PageCommand =
  | { kind: 'scroll'; pages: number }
  | { kind: 'click'; target: string }
  | { kind: 'highlight'; target: string }
  | { kind: 'fill'; target: string; text: string }

export type VoiceCommand = PageCommand | { kind: 'back' } | { kind: 'stop' }
export type VoiceRequest = {
  session: string
  command: PageCommand | { kind: 'start' | 'stop' | 'clear' }
}

export function labelKey(label: string): string {
  return label
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s、。,.!?！？「」『』]/gu, '')
}

function targetOf(label: string): string {
  return labelKey(label).replace(/(?:の?ボタン|の?リンク)$/u, '')
}

export function parseVoiceCommand(transcript: string, partial = false): VoiceCommand | null {
  const raw = transcript.trim().replace(/[。.!！、,]+$/u, '')
  const phrase = labelKey(raw).replace(/(?:ください|下さい)$/u, '')
  if (/^(?:止めて|とめて|ストップ|待って|停止|音声操作を終了)$/u.test(phrase)) {
    return { kind: 'stop' }
  }
  if (!phrase) {
    return null
  }
  if (/^(?:戻って|戻る|前のページに戻って|バック)$/u.test(phrase)) {
    return partial ? null : { kind: 'back' }
  }
  const scroll = phrase.match(
    /^(少し|ちょっと|もう少し)?(上|下)(?:に|へ|を)?(?:スクロール(?:して)?)?$/u
  )
  if (scroll) {
    const pages = (scroll[2] === '上' ? -1 : 1) * (scroll[1] ? 0.25 : 0.75)
    return partial ? null : { kind: 'scroll', pages }
  }
  // Keep dictated text verbatim. Only the field name goes to the page during a preview.
  const input = raw.match(/^「(.+)」(?:と|を)入力(?:して)?(?:ください|下さい)?$/u)
  if (input) {
    return partial
      ? { kind: 'highlight', target: '' }
      : { kind: 'fill', target: '', text: input[1] }
  }
  const named = raw.match(
    /^(?:(.+?)(?:に|へ)[、,\s]*)?[「『]?(.+?)[」』]?\s*(?:と|を)入力(?:して)?(?:ください|下さい)?$/u
  )
  if (named) {
    const target = labelKey(named[1] ?? '')
    const text = named[2].trim()
    if (!text) {
      return null
    }
    return partial ? { kind: 'highlight', target } : { kind: 'fill', target, text }
  }
  const click = phrase.match(
    /^(.+?)(?:を|の)?(?:クリック(?:して)?|押して|おして|開いて|ひらいて|タップ(?:して)?)$/u
  )
  if (click) {
    const target = targetOf(click[1])
    if (!target) {
      return null
    }
    return { kind: partial ? 'highlight' : 'click', target }
  }
  const point = phrase.match(/^(.+?)(?:を)?(?:ハイライト(?:して)?|を選んで|を指して)$/u)
  if (point || partial) {
    const target = targetOf(point?.[1] ?? phrase.replace(/(?:を|の|に)$/u, ''))
    if (target) {
      return { kind: 'highlight', target }
    }
  }
  return null
}

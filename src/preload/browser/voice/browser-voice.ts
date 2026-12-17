import type { IpcRenderer } from 'electron'
import {
  labelKey,
  VOICE_REQUEST,
  VOICE_RESPONSE,
  type VoiceRequest
} from '../../../shared/browser/voice/voice-command'

const controls =
  'button,a[href],input,textarea,[role="button"],[role="link"],[role="tab"],[role="menuitem"]'
const sensitive =
  /送信|送る|削除|消去|購入|確定|決済|支払|注文|投稿|公開|退会|解除|保存|送金|承認|send|submit|delete|remove|publish|purchase|pay|checkout|confirm|signout|logout|save/iu

function field(
  el: HTMLElement
): el is
  | (HTMLInputElement & { type: 'text' | 'search' | 'url' | 'email' | 'tel' })
  | HTMLTextAreaElement {
  return (
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement && ['text', 'search', 'url', 'email', 'tel'].includes(el.type))
  )
}

function names(el: HTMLElement): string[] {
  const labels = el
    .getAttribute('aria-labelledby')
    ?.split(/\s+/u)
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ')
  const names = [el.ariaLabel, labels, el.title, el.innerText]
  if (field(el)) {
    names.push(el.placeholder, ...Array.from(el.labels ?? [], (label) => label.innerText))
  } else if (el instanceof HTMLInputElement && ['button', 'submit'].includes(el.type)) {
    names.push(el.value)
  }
  return names.filter((name): name is string => !!name?.trim())
}

function available(el: HTMLElement): boolean {
  if (
    !el.isConnected ||
    el.closest('[inert],[hidden],[aria-hidden="true"],[aria-disabled="true"]') ||
    el.matches(':disabled') ||
    !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  ) {
    return false
  }
  const rect = el.getBoundingClientRect()
  const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2
  const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2
  return rect.width > 0 && rect.height > 0 && el.contains(document.elementFromPoint(x, y))
}

function blocked(el: HTMLElement): boolean {
  if (sensitive.test(names(el).map(labelKey).join(' '))) {
    return true
  }
  if (el instanceof HTMLButtonElement && el.form && el.type === 'submit') {
    return true
  }
  if (
    el instanceof HTMLAnchorElement &&
    (!/^https?:$/u.test(el.protocol) || el.hasAttribute('download'))
  ) {
    return true
  }
  if (
    el instanceof HTMLInputElement &&
    !field(el) &&
    !['button', 'checkbox', 'radio'].includes(el.type)
  ) {
    return true
  }
  return field(el) && (el.readOnly || /password|one-time-code|cc-/iu.test(el.autocomplete))
}

export function installBrowserVoice(ipc: Pick<IpcRenderer, 'on' | 'sendToHost'>): void {
  let session: string | null = null
  let selected: { element: HTMLElement; name: string } | null = null
  let ring: Animation | undefined
  const report = (message: string): void => ipc.sendToHost(VOICE_RESPONSE, session, message)
  function clear(): void {
    ring?.cancel()
    selected = null
  }
  function stop(): void {
    clear()
    session = null
    window.removeEventListener('keydown', interrupt, true)
    window.removeEventListener('pointerdown', interrupt, true)
    window.removeEventListener('pagehide', stop)
  }
  function interrupt(event: Event): void {
    if (event instanceof KeyboardEvent && ['Meta', 'Shift', 'Control', 'Alt'].includes(event.key)) {
      return
    }
    if (event.isTrusted && session) {
      report('stop')
      stop()
    }
  }
  ipc.on(VOICE_REQUEST, (_event, { session: id, command }: VoiceRequest) => {
    if (command.kind === 'start') {
      stop()
      session = id
      window.addEventListener('keydown', interrupt, true)
      window.addEventListener('pointerdown', interrupt, true)
      window.addEventListener('pagehide', stop)
      return
    }
    if (session !== id) {
      return
    }
    if (command.kind === 'stop') {
      return stop()
    }
    if (command.kind === 'clear') {
      return clear()
    }
    if (command.kind === 'scroll') {
      clear()
      window.scrollBy({ top: innerHeight * command.pages, behavior: 'instant' })
      return report(command.pages > 0 ? '下にスクロールしました' : '上にスクロールしました')
    }
    if (!('target' in command)) {
      return
    }
    const { target } = command
    const previous = ring?.playState === 'running' ? selected : null
    clear()
    let matches: HTMLElement[]
    if (target === 'それ' || target === 'そこ' || target === 'これ') {
      matches =
        previous && available(previous.element) && names(previous.element)[0] === previous.name
          ? [previous.element]
          : []
    } else if (!target) {
      const active = document.activeElement
      matches = active instanceof HTMLElement && field(active) && available(active) ? [active] : []
    } else {
      matches = Array.from(document.querySelectorAll<HTMLElement>(controls)).filter(
        (el) =>
          (command.kind !== 'fill' || field(el)) &&
          names(el).some((name) => labelKey(name) === target) &&
          available(el)
      )
    }
    const el = matches[0]
    if (!el) {
      return report('画面内に対象が見つかりません')
    }
    if (matches.length !== 1) {
      return report('同じ名前の候補が複数あります')
    }
    if (blocked(el)) {
      return report('この操作は手動で行ってください')
    }
    if (
      command.kind !== 'highlight' &&
      /(^|\.)(slack\.com|mail\.google\.com)$/iu.test(location.hostname)
    ) {
      return report('この操作は手動で行ってください')
    }
    selected = { element: el, name: names(el)[0] }
    ring = el.animate(
      [
        { outline: '3px solid Highlight', outlineOffset: '2px' },
        { outline: '3px solid Highlight', outlineOffset: '2px' }
      ],
      { duration: command.kind === 'highlight' ? 10000 : 800 }
    )
    const name = names(el)[0]?.slice(0, 50) ?? '入力欄'
    if (command.kind === 'highlight') {
      return report(name)
    }
    selected = null
    if (command.kind === 'click') {
      el.click()
      return report(`${name}を押しました`)
    }
    if (command.kind !== 'fill' || !field(el)) {
      return report('入力欄を指定してください')
    }
    if (el.value) {
      return report('入力済みの内容は上書きできません')
    }
    el.focus({ preventScroll: true })
    if (document.activeElement !== el || !available(el) || !field(el) || blocked(el) || el.value) {
      return report('入力できません')
    }
    el.value = command.text
    el.dispatchEvent(
      new InputEvent('input', { bubbles: true, inputType: 'insertText', data: command.text })
    )
    el.dispatchEvent(new Event('change', { bubbles: true }))
    report('入力しました')
  })
}

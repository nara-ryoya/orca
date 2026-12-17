import { useCallback, useEffect, useState, type RefObject } from 'react'
import { Mic, Square } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { openVoiceSettings } from '@/components/dictation/dictation-toasts'
import { useShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { keybindingMatchesAction } from '../../../../../shared/keybindings/matching'
import { BrowserVoiceBar, VOICE_MODEL } from './BrowserVoiceBar'

export function useBrowserVoiceControl(
  pageId: string,
  webview: RefObject<Electron.WebviewTag | null>,
  active: boolean,
  url: string
) {
  const t = useTranslate()
  const [listeningPage, setListeningPage] = useState<string | null>(null)
  const voice = useAppStoreKey('settings', (s) => s?.voice)
  const idle = useAppStoreKey('dictationState') === 'idle'
  const keys = useAppStoreKey('keybindings')
  const shortcut = useShortcutLabel('browser.voiceControl')
  const enabled = active && /^https?:\/\//iu.test(url)
  const configured =
    voice?.enabled && voice.sttModel === VOICE_MODEL && voice.dictationLanguage === 'ja'
  const listening = listeningPage === pageId && enabled && idle && configured
  if (listeningPage !== null && !listening) {
    setListeningPage(null)
  }
  const stop = useCallback(() => setListeningPage(null), [])
  const toggle = useCallback(() => {
    if (listening) {
      return stop()
    }
    if (!idle) {
      toast.info(t('browser.voiceControl.busy', 'Finish dictation before starting voice control.'))
      return
    }
    if (!configured) {
      toast.info(
        t('browser.voiceControl.setup', 'Enable dictation and select Nemotron 3.5 and Japanese.'),
        {
          action: {
            label: t('browser.voiceControl.settings', 'Voice settings'),
            onClick: openVoiceSettings
          }
        }
      )
      return
    }
    setListeningPage(pageId)
  }, [configured, idle, listening, pageId, stop, t])
  useEffect(() => {
    if (!enabled) {
      return
    }
    const off = window.api.ui.onBrowserVoiceControl((target) => {
      if (target.browserPageId === pageId) {
        toggle()
      }
    })
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing || event.repeat) {
        return
      }
      if (listening && event.key === 'Escape') {
        stop()
      } else if (
        keybindingMatchesAction('browser.voiceControl', event, getShortcutPlatform(), keys)
      ) {
        toggle()
      } else {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    addAppKeyListener('keydown', onKey)
    return () => {
      off()
      removeAppKeyListener('keydown', onKey)
    }
  }, [enabled, keys, listening, pageId, stop, toggle])
  const label = listening
    ? t('browser.voiceControl.stop', 'Stop voice control')
    : t('browser.voiceControl.start', 'Control the browser in Japanese')
  return {
    button: enabled ? (
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-pressed={listening}
        aria-label={label}
        title={[label, shortcut].filter(Boolean).join(' · ')}
        onClick={toggle}
      >
        <Mic className="size-3.5" />
      </Button>
    ) : null,
    bar:
      listening && voice ? (
        <BrowserVoiceBar key={pageId} webview={webview} voice={voice} stop={stop}>
          <Button size="xs" variant="secondary" onClick={stop} aria-label={label}>
            <Square className="size-3" />
            {t('browser.voiceControl.stopButton', 'Stop')}
          </Button>
        </BrowserVoiceBar>
      ) : null
  }
}

import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { useEffect, useState, type RefObject, type ReactNode } from 'react'
import { AudioLines } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { toast } from 'sonner'
import { useAudioCapture } from '@/components/dictation/use-audio-capture'
import { openVoiceSettings, showSpeechErrorToast } from '@/components/dictation/dictation-toasts'
import type { VoiceSettings } from '../../../../../shared/speech/speech-types'
import {
  parseVoiceCommand,
  VOICE_REQUEST,
  VOICE_RESPONSE,
  type VoiceRequest
} from '../../../../../shared/browser/voice/voice-command'
import { issueBrowserGuestNavigation } from '../host-guest/metadata/browser-guest-metadata-cache'

export const VOICE_MODEL = 'nemotron-3.5-asr-streaming-0.6b'

export function BrowserVoiceBar({
  webview,
  voice,
  stop,
  children
}: {
  webview: RefObject<Electron.WebviewTag | null>
  voice: VoiceSettings
  stop: () => void
  children: ReactNode
}) {
  const t = useTranslate()
  const [transcript, setTranscript] = useState('')
  const [status, setStatus] = useState(t('browser.voiceControl.preparing', 'Starting…'))
  const { start, stop: release, flushBufferedAudio } = useAudioCapture()
  const { microphoneDeviceId, microphoneDeviceLabel } = voice
  useEffect(() => {
    const guest = webview.current
    if (!guest) {
      stop()
      return
    }
    const session = createNonSecureContextUuid()
    let closed = false
    let started = false
    const speech = window.api.speech
    const post = async (command: VoiceRequest['command']): Promise<void> => {
      await guest.send(VOICE_REQUEST, { session, command } satisfies VoiceRequest)
    }
    const send = (command: VoiceRequest['command']): void => {
      if (!guest.isConnected) {
        return
      }
      void post(command).catch(() => {
        if (!closed) {
          end()
        }
      })
    }
    function dispose(): void {
      if (closed) {
        return
      }
      closed = true
      release()
      if (started) {
        void speech.cancelDictation(session).catch(() => undefined)
      }
      send({ kind: 'stop' })
    }
    function end(): void {
      dispose()
      stop()
    }
    const receive = (event: Electron.IpcMessageEvent): void => {
      if (closed || event.channel !== VOICE_RESPONSE || event.args[0] !== session) {
        return
      }
      const message: unknown = event.args[1]
      const name =
        typeof event.args[2] === 'string'
          ? event.args[2]
          : t('browser.voiceControl.field', 'Text field')
      switch (message) {
        case 'stop':
          return end()
        case 'highlight':
          return setStatus(name)
        case 'clicked':
          return setStatus(t('browser.voiceControl.clicked', 'Clicked {{name}}', { name }))
        case 'up':
          return setStatus(t('browser.voiceControl.up', 'Scrolled up'))
        case 'down':
          return setStatus(t('browser.voiceControl.down', 'Scrolled down'))
        case 'missing':
          return setStatus(t('browser.voiceControl.missing', 'No visible match'))
        case 'multiple':
          return setStatus(t('browser.voiceControl.multiple', 'Multiple controls have this name'))
        case 'manual':
          return setStatus(t('browser.voiceControl.manual', 'Use this control manually.'))
        case 'selectField':
          return setStatus(t('browser.voiceControl.selectField', 'Specify a text field.'))
        case 'nonempty':
          return setStatus(t('browser.voiceControl.nonempty', 'The field already contains text.'))
        case 'failed':
          return setStatus(t('browser.voiceControl.failed', 'Could not enter text'))
        case 'filled':
          return setStatus(t('browser.voiceControl.filled', 'Text entered'))
      }
    }
    const listen = (id: string, text: string, partial: boolean): void => {
      if (closed || id !== session || !text.trim()) {
        return
      }
      if (webview.current !== guest || !guest.isConnected) {
        return end()
      }
      setTranscript(text)
      const command = parseVoiceCommand(text, partial)
      if (!command) {
        send({ kind: 'clear' })
        setStatus(
          partial
            ? t('browser.voiceControl.recognizing', 'Recognizing…')
            : t('browser.voiceControl.retry', 'Please repeat the command.')
        )
      } else if (command.kind === 'stop') {
        end()
      } else if (command.kind === 'back') {
        if (guest.canGoBack()) {
          end()
          issueBrowserGuestNavigation(guest, (g) => g.goBack())
        } else {
          setStatus(t('browser.voiceControl.noHistory', 'No previous page'))
        }
      } else {
        send(command)
      }
    }
    const off = [
      speech.onPartialTranscript(({ sessionId, text }) => listen(sessionId, text, true)),
      speech.onFinalTranscript(({ sessionId, text }) => listen(sessionId, text, false)),
      speech.onError(({ sessionId, error }) => {
        if (!closed && sessionId === session) {
          showSpeechErrorToast(error)
          end()
        }
      }),
      speech.onStopped(({ sessionId }) => {
        if (sessionId === session) {
          end()
        }
      })
    ]
    const begin = async (): Promise<void> => {
      const models = await speech.getModelStates()
      if (closed) {
        return
      }
      if (!models.some((m) => m.id === VOICE_MODEL && m.status === 'ready' && !m.needsUpdate)) {
        toast.info(t('browser.voiceControl.download', 'Download Nemotron 3.5 in Voice settings.'), {
          action: {
            label: t('browser.voiceControl.settings', 'Voice settings'),
            onClick: openVoiceSettings
          }
        })
        end()
        return
      }
      send({ kind: 'start' })
      await start({
        sessionId: session,
        microphoneDeviceId,
        microphoneDeviceLabel,
        bufferAudio: true,
        onCaptureLost: end
      })
      if (closed) {
        return
      }
      started = true
      await speech.startDictation(VOICE_MODEL, undefined, session)
      if (closed) {
        await speech.cancelDictation(session)
        return
      }
      setStatus(t('browser.voiceControl.listening', 'Listening'))
      await flushBufferedAudio()
    }
    guest.addEventListener('ipc-message', receive)
    guest.addEventListener('will-navigate', end)
    guest.addEventListener('did-navigate', end)
    guest.addEventListener('render-process-gone', end)
    window.addEventListener('blur', end)
    document.addEventListener('visibilitychange', end)
    void begin().catch((error: unknown) => {
      if (!closed) {
        showSpeechErrorToast(String(error))
        end()
      }
    })
    return () => {
      off.forEach((dispose) => dispose())
      guest.removeEventListener('ipc-message', receive)
      guest.removeEventListener('will-navigate', end)
      guest.removeEventListener('did-navigate', end)
      guest.removeEventListener('render-process-gone', end)
      window.removeEventListener('blur', end)
      document.removeEventListener('visibilitychange', end)
      dispose()
    }
  }, [
    webview,
    stop,
    start,
    release,
    flushBufferedAudio,
    microphoneDeviceId,
    microphoneDeviceLabel,
    t
  ])
  return (
    <div className="flex items-center gap-2 border-b bg-muted px-3 py-1 text-xs text-foreground">
      <AudioLines aria-hidden className="size-4 shrink-0" />
      <span role="status" className="max-w-[40%] truncate">
        {status}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        {transcript ||
          t('browser.voiceControl.hint', 'Try “下にスクロール”, “詳細を押して” or “止めて”')}
      </span>
      {children}
    </div>
  )
}

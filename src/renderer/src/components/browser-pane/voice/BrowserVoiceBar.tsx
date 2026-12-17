import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { useEffect, useState, type RefObject, type ReactNode } from 'react'
import { AudioLines } from 'lucide-react'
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
  const [transcript, setTranscript] = useState('')
  const [status, setStatus] = useState('準備中…')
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
      if (message === 'stop') {
        end()
      } else if (typeof message === 'string') {
        setStatus(message)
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
        setStatus(partial ? '認識中…' : 'もう一度お話しください')
      } else if (command.kind === 'stop') {
        end()
      } else if (command.kind === 'back') {
        if (guest.canGoBack()) {
          end()
          issueBrowserGuestNavigation(guest, (g) => g.goBack())
        } else {
          setStatus('前のページはありません')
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
        toast.info('音声設定から Nemotron 3.5 をダウンロードしてください', {
          action: { label: '音声設定', onClick: openVoiceSettings }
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
      setStatus('聞き取り中')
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
  }, [webview, stop, start, release, flushBufferedAudio, microphoneDeviceId, microphoneDeviceLabel])
  return (
    <div className="flex items-center gap-2 border-b bg-muted px-3 py-1 text-xs text-foreground">
      <AudioLines aria-hidden className="size-4 shrink-0" />
      <span role="status" className="max-w-[40%] truncate">
        {status}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        {transcript || '「下にスクロール」「詳細を押して」「止めて」'}
      </span>
      {children}
    </div>
  )
}

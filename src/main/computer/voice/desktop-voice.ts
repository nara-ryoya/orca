import { app, globalShortcut, Notification, powerMonitor } from 'electron'
import { spawnProcess } from '@orca/process-host'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import type { Store } from '../../persistence/loading-store/store'
import {
  ensureSpeechServiceFactories,
  getSpeechModelManager,
  getSpeechSttService
} from '../../speech/speech-runtime-service'
import type { SttService, SttEvent } from '../../speech/stt-service'
import { isBackgroundLaunch } from '../../window/activation/foreground-activation-policy'
import { assertTeamAllowsComputerUse } from '../computer-team-policy'
import { findMacOSComputerUseExecutable } from '../macos-native/macos-native-provider-paths'

const shortcut = 'Control+Alt+Space'
const model = 'nemotron-3.5-asr-streaming-0.6b'

function notify(body: string): void {
  console.warn('[desktop voice]', body)
  if (Notification.isSupported()) {
    new Notification({ title: 'Orca · デスクトップ音声操作', body, silent: true }).show()
  }
}

function spawnHelper(program: string) {
  return spawnProcess({ program, args: ['--desktop-voice'], stdio: 'pipe' })
}

// One shortcut press creates one private microphone pipe. Neither renderer IPC
// nor text from a web page can inject a command into it.
class VoiceSession {
  private readonly owner = `desktop-voice-${randomUUID()}`
  private stt?: SttService
  private child?: ReturnType<typeof spawnHelper>
  private closed = false
  private readonly startup = setTimeout(() => this.end('音声操作を開始できませんでした'), 60000)

  constructor(private readonly onEnd: () => void) {}

  end(reason?: string): void {
    if (this.closed) {
      return
    }
    this.closed = true
    clearTimeout(this.startup)
    this.onEnd()
    this.child?.kill()
    void this.stt?.stopDictation(this.owner, { discard: true }).catch(() => undefined)
    if (reason) {
      notify(reason)
    }
  }

  async start(store: Store): Promise<void> {
    assertTeamAllowsComputerUse()
    const helper = await findMacOSComputerUseExecutable()
    if (this.closed) {
      return
    }
    if (!helper) {
      this.end('Orca Computer Use が見つかりません')
      return
    }
    await ensureSpeechServiceFactories()
    const models = await getSpeechModelManager(store).getModelStates()
    if (!models.some((m) => m.id === model && m.status === 'ready' && !m.needsUpdate)) {
      this.end('音声設定で Nemotron 3.5 をダウンロードしてください')
      return
    }
    if (this.closed) {
      return
    }
    this.stt = getSpeechSttService(store)
    await this.stt.startDictation(model, (event) => this.receive(event, helper), [], this.owner, {
      dictationLanguage: 'ja'
    })
    if (this.closed) {
      await this.stt.stopDictation(this.owner, { discard: true })
    }
  }

  private receive(event: SttEvent, helper: string): void {
    if (this.closed) {
      return
    }
    try {
      assertTeamAllowsComputerUse()
    } catch {
      this.end('チームの設定で Computer Use が無効になっています')
      return
    }
    if (event.type === 'error' || event.type === 'stopped') {
      this.end('音声認識が停止しました')
    } else if (event.type === 'ready' && !this.child) {
      this.openMicrophone(helper)
    } else if (event.type === 'partial' || event.type === 'final') {
      this.child?.stdin.write(`${JSON.stringify({ type: event.type, text: event.text ?? '' })}\n`)
    } else if (event.type === 'speech-pending') {
      this.child?.stdin.write(
        event.pending ? '{"type":"pending","text":""}\n' : '{"type":"idle","text":""}\n'
      )
    }
  }

  private openMicrophone(helper: string): void {
    const child = spawnHelper(helper)
    this.child = child
    child.stdout.on('error', () => this.end())
    child.stderr.on('error', () => this.end())
    child.stderr.resume()
    child.once('error', () => this.end('Orca Computer Use を起動できませんでした'))
    child.stdin.on('error', () => this.end())
    child.once('exit', (code) => {
      if (code === 71) {
        this.end('システム設定で「アクセシビリティ」を許可してください')
      } else if (code === 72) {
        this.end('マイクを使用できません。システム設定で入力機器とマイクの許可を確認してください')
      } else {
        this.end(code === 0 ? undefined : 'Orca Computer Use が停止しました')
      }
    })
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      if (this.closed) {
        return
      }
      const [rate, encoded] = line.split(' ')
      const sampleRate = Number(rate)
      if (
        !encoded ||
        encoded.length > 512000 ||
        !Number.isInteger(sampleRate) ||
        sampleRate < 8000 ||
        sampleRate > 384000
      ) {
        return
      }
      clearTimeout(this.startup)
      const bytes = Buffer.from(encoded, 'base64')
      const samples = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
      this.stt?.feedAudio(samples, sampleRate, this.owner)
    })
  }
}

let toggle: (() => void) | undefined

export function toggleDesktopVoice(): void {
  if (toggle) {
    toggle()
  } else if (!isBackgroundLaunch()) {
    notify('起動が終わってから、もう一度お試しください')
  }
}

export function registerDesktopVoice(store: Store): void {
  if (
    process.platform !== 'darwin' ||
    process.env.ORCA_DESKTOP_VOICE !== '1' ||
    isBackgroundLaunch()
  ) {
    return
  }
  let active: VoiceSession | undefined
  const stop = (): void => active?.end()
  toggle = () => {
    if (active) {
      stop()
      return
    }
    const session = new VoiceSession(() => {
      active = undefined
    })
    active = session
    void session
      .start(store)
      .catch(() =>
        session.end('音声操作を開始できませんでした。音声と Computer Use の設定を確認してください')
      )
  }
  const registered = globalShortcut.register(shortcut, toggleDesktopVoice)
  if (!registered) {
    notify('⌃⌥Space を登録できません。Orca のアプリメニューから音声操作を開始できます')
  }
  powerMonitor.on('lock-screen', stop)
  powerMonitor.on('suspend', stop)
  app.once('will-quit', () => {
    stop()
    toggle = undefined
    if (registered) {
      globalShortcut.unregister(shortcut)
    }
    powerMonitor.off('lock-screen', stop)
    powerMonitor.off('suspend', stop)
  })
}

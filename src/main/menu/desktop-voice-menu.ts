import { translateMain } from '../i18n/main-i18n'
import { isBackgroundLaunch } from '../window/activation/foreground-activation-policy'

export function desktopVoiceMenuItems(): Electron.MenuItemConstructorOptions[] {
  if (
    process.platform !== 'darwin' ||
    process.env.ORCA_DESKTOP_VOICE !== '1' ||
    isBackgroundLaunch()
  ) {
    return []
  }
  return [
    {
      label: translateMain('menu.toggleDesktopVoice', 'Toggle Desktop Voice Control'),
      click: () => {
        void import('../computer/voice/desktop-voice').then(({ toggleDesktopVoice }) =>
          toggleDesktopVoice()
        )
      }
    }
  ]
}

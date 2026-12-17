# Japanese desktop voice control on macOS

This experimental mode works while Orca is in the background. It uses the frontmost app's macOS Accessibility tree, the local Nemotron 3.5 model, and a closed set of Japanese commands. It does not send screenshots or audio to an AI service. The [embedded browser mode](browser-voice-control.md) has its own shortcut.

## Start

1. Complete the [development setup](../../.github/CONTRIBUTING.md#local-setup). Build the native helper with `ORCA_DESKTOP_VOICE=1 pnpm build:computer-macos` and launch with `ORCA_DESKTOP_VOICE=1 pnpm dev`.
2. In Voice settings, download Nemotron 3.5. Allow **Orca Voice Access** under System Settings → Privacy & Security → Accessibility. Choose the setup button to reveal the signed helper in Finder. Drag that app into the list if missing. The installed Orca app uses a separate permission entry. Press the shortcut again to request microphone access. The helper uses the default microphone. No screen recording permission is needed for this mode.
3. Press **Control + Option + Space** from any app, or use **Toggle Desktop Voice Control** in the Orca application menu. Wait for the listening panel. Speak one command at a time and wait for feedback before continuing. Anyone within microphone range can issue commands.
4. Press the shortcut again or say **止めて** to stop. Locking the screen, sleeping, quitting Orca, or three minutes without speech also ends the session.

## Try it

| What to say                                     | Expected effect                                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------- |
| メモを開いて → 新規メモ → 明日の予定と入力して  | Switch to Notes, create a note, then insert text at the caret. Pause after each command. |
| ファインダーに切り替えて → ダウンロードを開いて | Switch to Finder, then open Downloads.                                                   |
| 電卓を開いて → 5を押して                        | Launch Calculator and press a uniquely named button.                                     |
| 今何が見える                                    | Show the window title and a few available control names.                                 |
| 番号を見せて → 三番を押して                     | Label up to 40 controls and press the third if it still matches.                         |
| これはどこ → その下 → それを押して              | Highlight the control under the pointer, move to a control below it, then press it.      |
| さっきの                                        | Return to the previously highlighted control in the same window.                         |
| 下にスクロールして                              | Scroll near the pointer or in the middle of the front window.                            |
| コピーして → 貼り付けて                         | Copy a selection, then paste into a focused text control.                                |

## Limits

- Only apps with accessible windows and labeled controls work reliably. Canvas graphics, some web editors and custom controls may be missing. The panel outlines controls that expose AXPress. App-specific keyboard shortcuts can produce different results in different apps.
- Speech recognition can mishear a label or an instruction. Actions run after a final transcript. Stop also works on a partial transcript. Focus and target checks reduce accidental actions. They cannot guarantee intent or undo a completed action.
- The helper skips secure fields and known sensitive labels such as Send and Delete, and blocks input in several sensitive apps. This filter is incomplete. Stop voice control before handling secrets or making important changes. The voice panel can show transcript text on screen.
- There is no free-form agent planning, pixel-based targeting or spoken response. This is a macOS development feature, disabled by default.

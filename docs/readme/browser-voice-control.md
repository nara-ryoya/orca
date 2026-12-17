# Japanese voice control for the embedded browser

For other Mac apps, see [desktop voice control](desktop-voice-control.md).

This fork uses Orca's local Nemotron 3.5 model. Follow the [development setup](../../.github/CONTRIBUTING.md#local-setup) and run `pnpm dev`. Under Settings → Voice, enable dictation, download and select **Nemotron 3.5**, and choose Japanese. Allow microphone access when prompted.

Open an HTTP or HTTPS page in the desktop's embedded browser. Click the microphone in the address bar or press **Cmd+Shift+K** on macOS (**Ctrl+Shift+K** on Windows and Linux). The shortcut is configurable under Browser. Wait for the listening indicator. Say one command at a time and pause for the result.

![The command bar shows a partial transcript and the Details button is highlighted on a sample page](../assets/browser-voice-control.png)

| Say                    | Result                                                                 |
| ---------------------- | ---------------------------------------------------------------------- |
| 下にスクロールして     | Move down three quarters of a viewport.                                |
| 少し上に               | Move up a quarter of a viewport.                                       |
| 詳細をハイライトして   | Highlight a visible control named 詳細.                                |
| それを押して           | Click the highlighted control while it is still available.             |
| 詳細を押して           | Preview the matching control, then click when the transcript is final. |
| 検索欄に東京と入力して | Fill an empty field named 検索欄 with 東京.                            |
| 戻って                 | Go back in the current page's history.                                 |
| 止めて                 | Stop listening, even on a partial transcript.                          |

Use the stop button or the shortcut to cancel. Switching away from the active page, navigating to a new document, or taking over with a pointer press or a regular key in the page ends the session. A completed action cannot be undone by stopping.

The first version matches visible control names in the top document. It skips ambiguous matches, password fields, nonempty fields for text entry, common destructive or submit controls, and click or fill actions on Slack and Gmail. A site can still attach arbitrary behavior to a control. Try a test page first and avoid sensitive workflows. Frames, shadow roots, free-form planning, system-wide voice control, and remote streamed pages are outside this version.

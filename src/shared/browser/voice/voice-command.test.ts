import { expect, it } from 'vitest'
import { parseVoiceCommand } from './voice-command'

it('only previews a target until speech is committed, except for a stop request', () => {
  expect(parseVoiceCommand('詳細のボタンを押して。', true)).toEqual({
    kind: 'highlight',
    target: '詳細'
  })
  expect(parseVoiceCommand('詳細のボタンを押して。')).toEqual({ kind: 'click', target: '詳細' })
  expect(parseVoiceCommand('詳細のボタンを押してほしくない')).toBeNull()
  expect(parseVoiceCommand('下にスクロールして', true)).toBeNull()
  expect(parseVoiceCommand('戻って', true)).toBeNull()
  expect(parseVoiceCommand('止めて！', true)).toEqual({ kind: 'stop' })
})

it('preserves literal input and never turns quoted commands into actions', () => {
  expect(parseVoiceCommand('検索欄に「Orca 1.0」と入力して。', true)).toEqual({
    kind: 'highlight',
    target: '検索欄'
  })
  expect(parseVoiceCommand('検索欄に「Orca 1.0」と入力して。')).toEqual({
    kind: 'fill',
    target: '検索欄',
    text: 'Orca 1.0'
  })
  expect(parseVoiceCommand('「下にスクロールして」と入力して')).toEqual({
    kind: 'fill',
    target: '',
    text: '下にスクロールして'
  })
})

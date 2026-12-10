import { describe, it, expect } from 'vitest'
import { emptyListMessage } from './emptyListMessage'

describe('emptyListMessage', () => {
  it('条件なしで0件なら、未登録と伝える', () => {
    expect(emptyListMessage('', '')).toBe('登録された商品がありません。')
  })

  it('検索の言葉があって0件なら、条件に合わないと伝える', () => {
    expect(emptyListMessage('zzz', '')).toBe('条件に合う商品がありません。')
  })

  it('カテゴリで絞って0件なら、条件に合わないと伝える', () => {
    expect(emptyListMessage('', '飲料')).toBe('条件に合う商品がありません。')
  })
})

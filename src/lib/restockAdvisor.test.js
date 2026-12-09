import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./supabaseClient', () => ({ supabase: {} }))

import { fetchRestockReport, normalizeReport } from './restockAdvisor.js'

const fakeClient = (result) => ({ functions: { invoke: vi.fn(() => result) } })
const body = {
  ai: true,
  threshold: 5,
  report: {
    summary: '水を優先',
    items: [
      { product_id: 'p1', name: '天然水 2L', category: '飲料', quantity: 2, per_day: 1, days_left: 2, urgency: 'high', raised: false, suggested_qty: 30, reason: 'あと2日' },
      { product_id: 'p2', name: 'チョコ', category: null, quantity: 0, per_day: 0, days_left: null, urgency: 'weird', suggested_qty: null, reason: '' },
      { name: 'IDなしは捨てる' },
    ],
  },
}

afterEach(() => vi.useRealTimers())

describe('normalizeReport', () => {
  it('画面で使う項目に整える。不正な緊急度はlow、IDの無い行は捨てる', () => {
    const r = normalizeReport(body)
    expect(r.items).toHaveLength(2)
    expect(r.items[0]).toMatchObject({ productId: 'p1', daysLeft: 2, urgency: 'high', suggestedQty: 30 })
    expect(r.items[1]).toMatchObject({ category: '', urgency: 'low', daysLeft: null, suggestedQty: null })
    expect(r.ai).toBe(true)
  })
  it('形が違えば null', () => {
    expect(normalizeReport(null)).toBeNull()
    expect(normalizeReport({ report: {} })).toBeNull()
  })
})

describe('fetchRestockReport', () => {
  it('成功すると { ok, report } を返し、関数名としきい値を渡す', async () => {
    const client = fakeClient(Promise.resolve({ data: body, error: null }))
    const r = await fetchRestockReport(5, client)
    expect(r.ok).toBe(true)
    expect(client.functions.invoke).toHaveBeenCalledWith('restock-advisor', { body: { threshold: 5 } })
  })
  it('エラー・例外・形の違う返事は、例外にせず { ok: false, error }', async () => {
    expect((await fetchRestockReport(5, fakeClient(Promise.resolve({ data: null, error: new Error('401') })))).ok).toBe(false)
    expect((await fetchRestockReport(5, fakeClient(Promise.reject(new Error('network'))))).ok).toBe(false)
    expect((await fetchRestockReport(5, fakeClient(Promise.resolve({ data: { x: 1 }, error: null })))).ok).toBe(false)
  })
  it('60秒たっても返らなければ { ok: false }', async () => {
    vi.useFakeTimers()
    const p = fetchRestockReport(5, fakeClient(new Promise(() => {})))
    await vi.advanceTimersByTimeAsync(60000)
    const r = await p
    expect(r.ok).toBe(false)
    expect(r.error).toContain('時間')
  })
})

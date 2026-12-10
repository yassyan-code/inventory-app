// 補充の提案を Supabase Edge Function「restock-advisor」に頼む(第98課題)。
// 返ってきた形は信用せず、画面で使う項目だけを取り出して整える。
// supabase.functions.invoke は、ログイン中のJWTを自動で付けて呼ぶ。

import { supabase } from './supabaseClient'

const TIMEOUT_MS = 60000 // エージェントは複数回AIを呼ぶので、suggest-product(5秒)より長い
export const URGENCY_LABELS = { high: 'すぐ', medium: '今週中', low: '余裕あり' }

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v) => (typeof v === 'string' ? v : '')

/** サーバーの返事から、画面で使う形だけを取り出す。形が違えば null */
export function normalizeReport(body) {
  if (!body || typeof body !== 'object' || !body.report || !Array.isArray(body.report.items)) return null
  const items = body.report.items
    .filter((it) => it && typeof it.product_id === 'string' && typeof it.name === 'string')
    .map((it) => ({
      productId: it.product_id,
      name: it.name,
      category: str(it.category),
      quantity: num(it.quantity) ?? 0,
      perDay: num(it.per_day),
      daysLeft: num(it.days_left),
      urgency: Object.hasOwn(URGENCY_LABELS, it.urgency) ? it.urgency : 'low',
      raised: it.raised === true,
      capped: it.capped === true,
      lowered: it.lowered === true,
      suggestedQty: num(it.suggested_qty),
      reason: str(it.reason),
    }))
  return { summary: str(body.report.summary), items, ai: body.ai === true, threshold: num(body.threshold) }
}

/** 成功: { ok: true, report }  失敗: { ok: false, error }(例外にしない) */
export async function fetchRestockReport(threshold, client = supabase) {
  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), TIMEOUT_MS)
  })
  try {
    const call = client.functions
      .invoke('restock-advisor', { body: { threshold } })
      .then(({ data, error }) => ({ data, error }))
    const r = await Promise.race([call, timeout])
    if (r.timedOut) return { ok: false, error: '時間がかかりすぎました。もう一度お試しください' }
    if (r.error) return { ok: false, error: '補充の提案を作れませんでした。しばらくしてからお試しください' }
    const report = normalizeReport(r.data)
    if (!report) return { ok: false, error: '提案の形が正しくありませんでした' }
    return { ok: true, report }
  } catch {
    return { ok: false, error: '補充の提案を作れませんでした。通信を確かめてください' }
  } finally {
    clearTimeout(timer)
  }
}

// 補充の提案エージェントが使える「道具」と、最終レポートの組み立て(第98課題)。
// 道具は読み取り専用の2つ + 結果を提出する1つ。DBへの書き込み・削除・外部送信の道具は無い。
// 数字(残り数量・出庫ペース・残り日数)はコードで計算する。AIには順位・緊急度・理由だけを決めさせる。

export const MAX_LOW_ITEMS = 50 // AIに見せる不足商品の上限
export const MAX_REASON = 120
export const MAX_SUMMARY = 200
export const MAX_QTY = 1000
export const TARGET_DAYS = 21 // 補充の目安: 3週間分(出庫ペース × 21日)から、今の数量を引く
export const URGENCIES = ['high', 'medium', 'low']
const RANK = { high: 0, medium: 1, low: 2 }
const NAME_LIMIT = 100

export const TOOL_DEFS = [
  {
    name: 'list_low_stock',
    description:
      '在庫が少ない(しきい値以下の)商品の一覧を返す。引数は無い(しきい値は利用者が決めている)。' +
      '各商品の product_id・商品名・カテゴリ・現在数量が入る。読み取り専用',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'get_usage',
    description:
      '商品ごとの、直近の出庫ペース(1日あたり)と、今の数量があと何日もつか(days_left)を返す。' +
      '出庫の履歴が無ければ days_left は null。補充の目安数量 suggested_qty(3週間分から今の数量を引いた数。' +
      '履歴が無い・すでに足りているなら null)もシステムが計算して返す。product_ids は list_low_stock で得たIDだけ使える。読み取り専用',
    input_schema: {
      type: 'object',
      properties: {
        product_ids: { type: 'array', items: { type: 'string' }, description: '調べる商品のID(最大30件)' },
        days: { type: 'integer', description: '何日分の履歴を見るか(7〜90。省略すると30)' },
      },
      required: ['product_ids'],
    },
  },
  {
    name: 'submit_report',
    description:
      '補充の提案を提出する。1回だけ呼べる。items には、補充が必要だと判断した商品を、優先度の高い順に入れる。' +
      '数量・日数・補充の目安数量などの数字は書かなくてよい(システムが入れる)。提案であり、発注は人が決める',
    input_schema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: `全体の一言まとめ(${MAX_SUMMARY}文字以内)` },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              product_id: { type: 'string' },
              urgency: { type: 'string', enum: URGENCIES, description: 'high=すぐ / medium=今週中 / low=余裕あり' },
              reason: { type: 'string', description: `理由を、数量と出庫ペースに基づいて一言で(${MAX_REASON}文字以内)` },
            },
            required: ['product_id', 'urgency', 'reason'],
          },
        },
      },
      required: ['summary', 'items'],
    },
  },
]

const clip = (s, n) => (typeof s === 'string' && s.length > n ? s.slice(0, n) + '…' : s)

/** 数量と出庫ペースから、コードで決める「最低限の緊急度」。AIがこれより低く言っても、これに引き上げる */
export function floorUrgency(quantity, daysLeft) {
  if (quantity <= 0) return 'high'
  if (daysLeft !== null && daysLeft <= 7) return 'high'
  if (daysLeft !== null && daysLeft <= 14) return 'medium'
  return 'low'
}

const moreUrgent = (a, b) => (RANK[a] <= RANK[b] ? a : b)

/**
 * db: { listStock(): [{product_id,name,category,quantity}], listOutflows(sinceIso): [{product_id,change}] }
 * threshold: 利用者が決めた「少ない」の基準
 */
export function createRestockTools({ db, threshold, now = () => new Date() }) {
  const low = new Map() // product_id -> 商品
  const usageCache = new Map() // days -> Map(product_id -> {per_day, days_left, outflow})
  let listed = false
  let submitted = null

  async function usageFor(days) {
    if (usageCache.has(days)) return usageCache.get(days)
    const since = new Date(now().getTime() - days * 86400000).toISOString()
    const rows = await db.listOutflows(since)
    const sum = new Map()
    for (const r of rows) sum.set(r.product_id, (sum.get(r.product_id) ?? 0) + Math.abs(r.change))
    const out = new Map()
    for (const p of low.values()) {
      const outflow = sum.get(p.product_id) ?? 0
      const perDay = outflow / days
      out.set(p.product_id, {
        outflow,
        per_day: Math.round(perDay * 100) / 100, // 小数2桁(1桁だと、0.03が0に見えて「あと90日」と矛盾する)
        days_left: perDay > 0 ? Math.floor(p.quantity / perDay) : null,
        // 補充の目安はコードで決める(AIに任せると、同じ商品でも実行ごとに数が大きくぶれた)
        suggested_qty: perDay > 0 && Math.ceil(perDay * TARGET_DAYS - p.quantity) > 0
          ? Math.min(MAX_QTY, Math.ceil(perDay * TARGET_DAYS - p.quantity))
          : null,
      })
    }
    usageCache.set(days, out)
    return out
  }

  const impl = {
    async list_low_stock() {
      const all = await db.listStock()
      low.clear()
      for (const s of all) if (s.quantity <= threshold) low.set(s.product_id, s)
      listed = true
      const items = [...low.values()].sort((a, b) => a.quantity - b.quantity)
      return {
        threshold,
        total: items.length,
        items: items.slice(0, MAX_LOW_ITEMS).map((s) => ({
          product_id: s.product_id,
          name: clip(s.name, NAME_LIMIT),
          category: s.category ?? '',
          quantity: s.quantity,
        })),
      }
    },

    async get_usage({ product_ids, days = 30 } = {}) {
      if (!listed) return { error: '先に list_low_stock を呼んでください' }
      if (!Array.isArray(product_ids) || product_ids.length === 0 || product_ids.length > 30)
        return { error: 'product_ids は1〜30件の配列' }
      if (!Number.isInteger(days) || days < 7 || days > 90) return { error: 'days は7〜90の整数' }
      const unknown = product_ids.filter((id) => !low.has(id))
      if (unknown.length) return { error: `不足リストに無いIDです: ${unknown.slice(0, 3).join(', ')}` }
      const usage = await usageFor(days)
      return {
        days,
        items: product_ids.map((id) => ({ product_id: id, quantity: low.get(id).quantity, ...usage.get(id) })),
      }
    },

    async submit_report(input = {}) {
      if (submitted) return { error: '提出は1回だけです' }
      if (!listed) return { error: '先に list_low_stock を呼んでください' }
      const { summary, items } = input
      if (typeof summary !== 'string' || !summary.trim() || summary.length > MAX_SUMMARY)
        return { error: `summary は1〜${MAX_SUMMARY}文字` }
      if (!Array.isArray(items) || items.length > MAX_LOW_ITEMS) return { error: 'items の形が違います' }
      const seen = new Set()
      for (const it of items) {
        if (!it || typeof it.product_id !== 'string' || !low.has(it.product_id))
          return { error: '不足リストに無い product_id が含まれています' }
        if (seen.has(it.product_id)) return { error: 'product_id が重複しています' }
        seen.add(it.product_id)
        if (!URGENCIES.includes(it.urgency)) return { error: 'urgency は high / medium / low' }
        if (typeof it.reason !== 'string' || !it.reason.trim() || it.reason.length > MAX_REASON)
          return { error: `reason は1〜${MAX_REASON}文字` }
      }
      submitted = { summary: summary.trim(), items }
      return { accepted: true }
    },
  }

  /**
   * 最終レポートを組み立てる。数字はすべてコードが入れる。
   * - 不足している商品は全件載せる(AIが漏らしても、数量だけの行として足す)
   * - 緊急度は、数量と出庫ペースから決まる最低ラインより低くならない
   */
  async function finalize() {
    if (!listed) await impl.list_low_stock()
    const usage = await usageFor(30)
    const byId = new Map((submitted?.items ?? []).map((it) => [it.product_id, it]))
    const order = new Map((submitted?.items ?? []).map((it, i) => [it.product_id, i]))

    const rows = [...low.values()].map((p) => {
      const u = usage.get(p.product_id)
      const ai = byId.get(p.product_id)
      const floor = floorUrgency(p.quantity, u.days_left)
      const hasHistory = u.days_left !== null
      // 緊急度はコードが決める(AIは順番と理由を担当)。
      // 履歴あり: 残り日数の基準。履歴なし: ペースが分からないので、在庫0なら high、それ以外は medium
      // (「すぐ」とも「余裕あり」とも言えない。同じ条件なのにAIの気分で結果が分かれるのも防ぐ)
      const urgency = hasHistory ? floor : p.quantity <= 0 ? 'high' : 'medium'
      const diff = ai ? RANK[urgency] - RANK[ai.urgency] : 0 // 正: AIより余裕、負: AIより緊急
      const capped = !hasHistory && diff > 0
      const lowered = hasHistory && diff > 0
      return {
        product_id: p.product_id,
        name: p.name,
        category: p.category ?? '',
        quantity: p.quantity,
        per_day: u.per_day,
        days_left: u.days_left,
        urgency,
        raised: diff < 0, // AIの判断より、コードの基準のほうが緊急(引き上げ)
        lowered, // 履歴あり: AIの判断より、残り日数の基準のほうが余裕(引き下げ)
        capped, // 履歴なし: 「すぐ」を「今週中」に下げた
        suggested_qty: u.suggested_qty, // コードが計算した数。AIの出力は使わない
        reason: ai ? ai.reason : '',
      }
    })
    // 並び順: 緊急度 → 欠品(数量0)を先に → 残り日数が少ない順(履歴なしは後ろ) → AIが付けた順
    const daysKey = (r) => (r.days_left === null ? 1e9 : r.days_left)
    rows.sort(
      (a, b) =>
        RANK[a.urgency] - RANK[b.urgency] ||
        Number(b.quantity <= 0) - Number(a.quantity <= 0) ||
        daysKey(a) - daysKey(b) ||
        (order.get(a.product_id) ?? 1e9) - (order.get(b.product_id) ?? 1e9) ||
        a.quantity - b.quantity,
    )
    // 要約の1行目は、件数をコードが数えて作る(AIの文は、件数と食い違うことがあるため、補足として後ろに付ける)
    const count = (k) => rows.filter((r) => r.urgency === k).length
    const parts = [['すぐ', 'high'], ['今週中', 'medium'], ['余裕あり', 'low']]
      .map(([label, k]) => [label, count(k)])
      .filter(([, n]) => n > 0)
      .map(([label, n]) => `${label}${n}件`)
    const head = rows.length ? `在庫が少ない${rows.length}件のうち、${parts.join('・')}です。` : ''
    return { summary: head + (submitted?.summary ?? ''), items: rows }
  }

  return { impl, finalize, getSubmitted: () => submitted }
}

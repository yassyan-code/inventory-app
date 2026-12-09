// 補充の提案(Edge Function の本体)。第98課題。Web標準の Request → Response だけで書いてある。
// 守り方: ログイン必須 → 回数制限 → 入力検証 → エージェント(読み取り専用の道具だけ)。
// AIが失敗しても、数量だけの一覧(AIなし)を返す。AIは補助。

import { createAnthropicClient } from './anthropicClient.js'
import { getUserId } from './chatGuard.js'
import { runRestockAgent } from './restockAgent.js'
import { createRestockTools } from './restockTools.js'
import { createStockDb } from './supabaseRest.js'
import { CORS_HEADERS } from './suggestProductHandler.js'

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

const DEFAULT_THRESHOLD = 5

// env: { url, anonKey, apiKey }  limiter: createRateLimiter() の戻り値
// dbFactory / clientFactory は、テストで偽物に差し替えるための口
export function createRestockHandler({
  env,
  limiter,
  fetchImpl = fetch,
  dbFactory = (jwt) => createStockDb({ url: env.url, anonKey: env.anonKey, jwt, fetchImpl }),
  clientFactory = () => createAnthropicClient({ apiKey: env.apiKey, fetchImpl }),
  now = () => new Date(),
}) {
  return async function handler(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS })
    if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })

    const authHeader = req.headers.get('authorization')
    const userId = await getUserId(authHeader, { url: env.url, anonKey: env.anonKey, fetchImpl })
    if (!userId) return json(401, { error: 'ログインが必要です' })
    const jwt = /^Bearer\s+(\S+)$/.exec(authHeader)[1]

    if (!limiter.allow(userId)) {
      return json(429, { error: '短時間に実行しすぎです。しばらくしてからお試しください' })
    }

    let input
    try {
      input = await req.json()
    } catch {
      return json(400, { error: 'invalid json' })
    }
    const threshold = input?.threshold ?? DEFAULT_THRESHOLD
    if (!Number.isInteger(threshold) || threshold < 0 || threshold > 1000) {
      return json(400, { error: 'threshold は0〜1000の整数です' })
    }

    const { impl, finalize } = createRestockTools({ db: dbFactory(jwt), threshold, now })
    let ai = false
    let run_status = 'not_run'
    let meta = { status: 'not_run', tokens: 0 }

    try {
      if (env.apiKey) {
        const run = await runRestockAgent({
          goal: `在庫が ${threshold} 以下の商品について、補充の提案を作ってください。`,
          tools: impl,
          client: clientFactory(),
        })
        ai = run.status === 'done'
        run_status = run.status
        meta = { status: run.status, tokens: run.tokens, blocked: run.blocked.length }
      } else {
        console.error('[restock-advisor] ANTHROPIC_API_KEY が設定されていません')
      }
      // AIが失敗・未設定でも、DBの数字だけで組み立てる(提案の文は空になる)
      const report = await finalize()
      // 不足している商品が無いときは、AIが何も提出しなくて正常(AIが使えなかったわけではない)
      if (run_status === 'done_without_submit' && report.items.length === 0) ai = true
      return json(200, { report, ai, threshold, meta })
    } catch (err) {
      console.error('[restock-advisor] エラー', err?.message)
      return json(500, { error: '補充の提案を作れませんでした' })
    }
  }
}

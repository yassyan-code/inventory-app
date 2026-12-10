// Supabase Edge Function: 補充の提案エージェント(第98課題)。
// 本体は ../_shared/restockHandler.js(テスト済み)。ここは環境変数を渡して起動するだけ。
//
// 必要な環境変数(Supabase が自動で入れる): SUPABASE_URL, SUPABASE_ANON_KEY
// 自分で設定する(Secrets): ANTHROPIC_API_KEY(suggest-product と共通)

import { createRateLimiter } from '../_shared/chatGuard.js'
import { createRestockHandler } from '../_shared/restockHandler.js'

const handler = createRestockHandler({
  env: {
    url: Deno.env.get('SUPABASE_URL'),
    anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
    apiKey: Deno.env.get('ANTHROPIC_API_KEY'),
  },
  // エージェントは1回に複数回AIを呼ぶので、suggest-product より厳しく: 1ユーザー10分に6回まで
  limiter: createRateLimiter({ limit: 6, windowMs: 10 * 60 * 1000 }),
})

Deno.serve(handler)

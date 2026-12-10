// Anthropic の Messages API を fetch だけで呼ぶ薄いクライアント(第96課題)。
// Deno(Edge Functions)でも Node(テスト)でも同じコードが動く。SDKの messages.create と同じ形にしてある。
// APIキーは呼び出し側(サーバー側の環境変数)から渡す。ブラウザには渡らない。

export function createAnthropicClient({ apiKey, fetchImpl = fetch, baseUrl = 'https://api.anthropic.com' }) {
  return {
    messages: {
      async create(body, { signal } = {}) {
        const res = await fetchImpl(`${baseUrl}/v1/messages`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify(body),
          signal,
        })
        // 本文(エラーの詳細)は返さない。ステータスだけ。
        if (!res.ok) throw new Error(`Anthropic API error: ${res.status}`)
        return res.json()
      },
    },
  }
}

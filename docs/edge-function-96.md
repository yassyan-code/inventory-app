# 第96課題 上級の型を載せる(AIを Supabase Edge Function として本番へ届く形にする)

作成日: 2026-12-03。対象: 商品登録の「商品名の整形+カテゴリ提案」(第63課題・構造化出力)。
提出用の図: `docs/images/96-edge-function.png`

## ① 何を選んだか、なぜ選んだか

候補は4つ(AI を本番へ / チャットを本番へ / 書き込みの全体レート制限 / 監視の通知確認)。**本人が「商品名の整形+カテゴリ提案を本番へ」を選んだ**。

選ぶ軸は「今一番の弱点を埋める」。このアプリの AI 機能(チャット・商品名の整形・資料への質問・エージェント)は、実装もテストも済んでいるのに、**本番(Railway)では1つも動いていなかった**。Railway は静的配信だけで、AI に必要な秘密鍵を置ける場所がなく、Vercel の関数には届かなかったため(`architecture-overview.md` の点線)。第56課題で「Edge Functions へ移す」と決めたまま、積み残しになっていた。

商品名の整形を最初の1つにした理由:
- チャットより小さく、「入力→AI→決まった形の出力」の1本道で、移行の型を試すのに向く。
- 防御の部品(ログイン確認・回数制限・入力検証)をチャットと共有しているので、ここで作った型が、そのままチャットの移行に使える。

## ② 何を作ったか

```
 ブラウザ(Railway のページ)
   │ supabase.functions.invoke('suggest-product')  ← ログイン中の JWT を自動で付ける
   ▼
 Supabase Edge Function (Deno)
   ① ゲートウェイ: JWT として正しいか(verify_jwt)
   ② getUserId: 「ログインした本人か」(anon キーだけの呼び出しはここで断る)
   ③ 回数制限(1人 10分に30回)
   ④ 入力検証 → ⑤ Anthropic API(鍵は Secrets。ブラウザには渡らない)
   ⑥ 返事の検証(形が違えば捨てる)
```

| ファイル | 役割 |
|---|---|
| `supabase/functions/suggest-product/index.ts` | 起動するだけ(環境変数を渡す) |
| `supabase/functions/_shared/suggestProductHandler.js` | 本体。Request→Response。順番は上の①〜⑥ |
| `supabase/functions/_shared/anthropicClient.js` | Anthropic を fetch だけで呼ぶ薄いクライアント |
| `supabase/functions/_shared/suggestProduct.js`・`chatGuard.js` | 既存のロジックを移動(中身は変えていない)。`api/_lib/` には再エクスポートを残し、既存テストはそのまま通る |
| `src/lib/productSuggest.js` | `/api/suggest-product` への fetch を `supabase.functions.invoke` に変更。失敗・遅延は `null`(手入力のまま進める) |
| `supabase/config.toml` | CLI 用の最小設定(`verify_jwt = true`) |
| `.oxlintrc.json` | Deno のグローバルを `supabase/functions/**/*.ts` だけに許可 |

### 判断したこと
- **Anthropic SDK でなく fetch**: Deno でも Node のテストでも同じコードが動き、偽の fetch でテストできる。SDK の `messages.create` と同じ形にして、既存ロジックは変更なし。
- **ロジックの置き場所を `supabase/functions/_shared/` に移す**: Edge Function のデプロイは、関数のフォルダの外のファイルを持っていかない可能性があるため。元の `api/` は再エクスポートにして、重複を作らない。
- **CORS は `*`**: 認証は Cookie ではなく Bearer(JWT)なので、他のサイトから呼ばれても、ログインした本人の JWT がなければ 401 になる。
- **ゲートウェイの JWT 検査だけに頼らない**: anon キーも JWT として通るため。`getUserId` で本人確認を続ける。

## ③ 動かして確認した結果

| 確認 | 結果 |
|---|---|
| テスト | 95 → **111件**が全部通る(ハンドラ11件・画面側5件を追加)。lint・build も通る |
| プリフライト(OPTIONS) | 204、CORS ヘッダーあり(staging に実際に呼んで確認) |
| 鍵なしの POST | 401(ゲートウェイが断る) |
| 壊れたトークン | 401(ゲートウェイが断る) |
| **anon キーだけの POST** | 401「ログインが必要です」(**私たちのコードが断る**) |
| ログインした状態で、画面側のコード(`suggestProductFields`)を通す | `{"name":"カルビー ポテトチップス うすしお 60g","category":"菓子"}`、2456ms |

入力は「【送料無料】カルビー ポテトチップス うすしお 60g ×12袋 まとめ買い あす楽」。宣伝文句が消え、メーカー名と内容量が残り、既存カテゴリ「菓子」が選ばれた。

## ④ 何が良くなったか

- **構造の弱点が消えた**: 「本番の入口(Railway)から AI に届かない」という行き止まりが、「Supabase の関数に届く」に変わった。秘密鍵は Supabase の Secrets にあり、ブラウザには渡らない。
- **チャットの移行への道が開いた**: 防御部品が共有フォルダにあり、同じ型で移せる。
- **既存の守りは落ちていない**: ログイン必須→回数制限→入力検証→出力検証の順番は、Vercel 版と同じ。テストで確かめている。

## 気づき(本人の言葉)

「ある」と「使える」は別で、動作確認の種類を分けて確かめて初めて「やってある」と言えた。

デプロイの成功の確認だけだったら、staging に ANTHROPIC_API_KEY が入っていないことに気づけなかった。だから次は、必要なキーがすべて環境に入っているかと、実際に1回呼び出して動くかも確認する。

## 未確認・未完了

- **production には、まだデプロイしていない**。今回確認したのは staging(`rhowcziknvabdranlhvf`)だけ。Railway 本番の画面で AI が動くには、production の Supabase に関数のデプロイと `ANTHROPIC_API_KEY` の設定が要る。
- 成功の確認は **1回だけ**(2456ms)。5秒のタイムアウトに対する余裕や、コールドスタートの遅さは、繰り返し測っていない。
- 画面の実操作(バーコードを読む→AI が埋める)は通していない。商品名の整形の呼び出し部分(`suggestProductFields`)だけを、ログイン状態で確認した。
- 回数制限は、インスタンスごとのメモリ上にある。完全な上限ではなく、連打を抑える防波堤。
- `SUPABASE_ANON_KEY` は、Supabase の画面で「非推奨」と表示されている。今は動くが、将来は新しい方式への切り替えが要る可能性がある。
- Deno が手元にないため、型検査はしていない。デプロイ(バンドル)の成功と、実際の動作で確認した。
- チャット機能(`CHAT_ENABLED = false`)は、今回は触っていない。

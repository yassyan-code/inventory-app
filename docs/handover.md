# 引き継ぎメモ

次にこのアプリを開発・保守する人向けのメモです。全体構成・主要ファイル・触るときの注意点をまとめています。

## 1. 全体構成

- **フロントエンド**: Vite + React（PWA対応）。SPA、ルーティングライブラリは使わずタブ切り替えのみ
- **バックエンド**: AI機能は **Supabase Edge Functions**（`suggest-product`・`restock-advisor`、staging・production の両方にデプロイ済み）。`api/chat.js`（Vercel Functions）は未使用のチャット用。それ以外のデータ操作はフロントから直接Supabaseを呼んでいる
- **DB/認証**: Supabase（Postgres + Auth）
- **デプロイ（本番）**: **Railway**。Dockerfile（2段階ビルド+nginx）でビルドし、静的ファイルのみ配信。
  GitHub連携済みで`master`へのpushで本番自動デプロイ
- **デプロイ（Vercel、補助的）**: 同じリポジトリがVercelにもGitHub連携で自動デプロイされるが、
  SSO保護が有効で一般ユーザーはアクセスできない。**チャット機能(`/api/chat`)はVercel Functions前提の
  実装のため、Railway本番では動かない**（`App.jsx`の`CHAT_ENABLED = false`でタブごと非表示にしている）。
  Vercel環境ではチャットを含めて動作確認できるので、チャット周りを触るときはVercel側で確認する。
  Railwayは以前から本番として稼働していたが、ドキュメント各所にVercelを本番と書いた古い記述が
  残っていた（2026-09-27に気づいて修正）。「本番URL」は基本的にRailwayのものを正とする

```
inventory-app/
  src/
    App.jsx                  タブ切り替え・ログイン状態の出し分け
    components/
      Auth.jsx                ログイン・アカウント作成フォーム
      CameraScanner.jsx       スマホカメラでのバーコード読取
      HardwareScannerInput.jsx  PC用スキャナー入力（キーボードエミュレーション型）
      RegisterPanel.jsx       スキャン→登録・入出庫のメイン画面（バリデーションもここ）
      InventoryList.jsx       在庫一覧・検索・並び替え・CSVエクスポート
      RestockPanel.jsx        補充の提案(AIエージェント)の画面
      ChatPanel.jsx            AIチャットUI
    lib/
      supabaseClient.js       Supabaseクライアント初期化
      inventory.js             在庫データのCRUD（DBアクセスはここに集約）
      productLookup.js         JANコード→商品名の自動取得（Yahoo! API）
      csv.js                   CSV変換・ダウンロード処理
      productSuggest.js        suggest-product を呼ぶ
      restockAdvisor.js        restock-advisor を呼ぶ
      emptyListMessage.js      在庫一覧が0件のときの案内文
      *.test.js                テスト（`npm test`）
  api/
    chat.js                    Claude APIを呼ぶサーバーレス関数（APIキーはここだけで使用）
  supabase/
    schema.sql                 新規構築用の完全なテーブル定義
    functions/                 Edge Functions（共通の処理とテストは _shared/）
    002_add_category.sql       追加マイグレーション（カテゴリ列）
    003_add_archived.sql       追加マイグレーション（非表示フラグ）
    004〜013_*.sql             チーム分離・権限・エラーログ・監査ログなど
  docs/
    manual.md / spec.md / handover.md  この3点セット
    architecture.md                    全体構成図・データフロー・設計判断（第55回）
    threat-model.md                    脅威モデル・対策一覧（第54回）
    project-plan-chat-migration.md     チャット機能のRailway対応・見積り＆工程（第56回、未着手）
    scale-bottleneck.md                負荷実験で見つけたボトルネックとスケール方針（第58回）
    spof.md                            単一障害点マップと冗長化の設計（第59回）
    async-architecture.md              待たせない・詰まらせない非同期設計（第60回、設計のみ・未実装）
    data-pipeline.md                   集めて・整えて・貯める日次集計パイプライン（第61回、SQL作成済み・未適用）
    read-scaling.md                    読み取りを手前に置くキャッシュ階層の設計（第62回、設計のみ・未実装）
    ai-structured-output.md            AIで商品名の整形・カテゴリ提案（第63回、構造化出力。/apiが要るので本番Railwayでは未稼働）
    rag.md                             docs/を意味で検索して根拠つきで答えるRAG（第64回、scripts/rag/。ローカルのみ・Supabase未適用）
```

## 2. ローカル開発の始め方

READMEの「セットアップ手順」参照。要点だけ書くと:

1. `npm install`
2. Supabaseプロジェクトを作り、`supabase/schema.sql`をSQL Editorで実行（新規構築の場合。既存DBに追いつく場合は`002_`以降を順に確認して実行。適用前に同名の表・トリガーが無いか確かめる）
3. `.env.example`をコピーして`.env`を作成し、Supabase・Yahoo!・Anthropicの各キーを入れる
4. `npm run dev`

## 3. データの流れ・設計判断

- **在庫データは`products`と`stock_items`の1:1構成**。分けている理由は「商品マスタ」と「現在数」を分離し、`stock_movements`（入出庫履歴）で変動を追跡できるようにするため
- **論理削除（`archived_at`）を使っている**。物理削除にすると`stock_movements`の履歴が親を失って壊れるため、あえて残す設計
- **RLSは`team_id`単位で分離済み**（第16回）。さらに第17回で`role`による書き込み制限を追加（`owner`のみ商品マスタを操作可）。詳細は[認証メモ](auth.md)と`supabase/006_add_multitenancy.sql` / `007_role_write_policies.sql`
- **`stock_items`はSupabaseの結合結果が配列で返ることも単一オブジェクトで返ることもある**（`product_id`にunique制約があるため環境によって挙動が違う）。`inventory.js`の`extractQuantity()`で両対応しているので、ここを消さないこと

## 4. 触るときに注意してほしい箇所

| 箇所 | 注意点 |
|---|---|
| `main.jsx` | `StrictMode`を意図的に外している。カメラ(`getUserMedia`)の二重初期化でエラーになるため。React 19以降で直った場合は戻せるか要確認 |
| `RegisterPanel.jsx` の入力バリデーション | `MAX_NAME_LENGTH`等の定数で上限を管理。DBのカラム長制限とは連動していないので、DB側の制約を変えたらここも合わせて見直す |
| `supabase/functions/` | `git push` では反映されない。`supabase functions deploy` で staging → production の順にデプロイする。先に画面だけマージすると本番でエラーになる |
| 回数制限 | Edge Functions と `api/chat.js` の制限は、関数のインスタンスごと。厳密な上限ではない |
| `App.css` の `.category-edit-trigger` | 過去に`background: none`だけだと背景色が透明にならずPCで文字が見えなくなる不具合があった。`background-color: transparent`を明示している。安易に消さないこと |
| 環境変数 | `.env`はgit管理外。ローカル・Railway・Vercelそれぞれに`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` / `VITE_YAHOO_APP_ID`（任意）を設定する必要がある。`ANTHROPIC_API_KEY`（VITE_プレフィックスなし、サーバー専用）は Supabase の staging・production の Edge Functions の Secrets に登録する（チャットを使うなら Vercel にも） |
| LAN内IPアドレスでのアクセス | `http://192.168.x.x`はブラウザがセキュアコンテキストと見なさずカメラが動かない。動作確認は本番URL（https）かローカルの`https://localhost`を使う |

## 5. デプロイ・運用フロー

- PRを出す前に `bash scripts/pre-pr-check.sh`（lint・テスト・ビルド）を流す
- 機能ごとにブランチを切り、PRを作成 → レビュー（コメント） → `master`にマージ → RailwayとVercelの両方に自動デプロイ
- コンフリクトが起きた場合は、コンフリクト側のブランチで`git merge origin/master`しローカルで解消してからpush（過去の対応例: [関門⑧のPR #1, #2](https://github.com/yassyan-code/inventory-app/pulls?q=is%3Apr+is%3Aclosed)参照）
- **マージ後は必ずRailwayのデプロイ結果（SUCCESS/FAILED）を確認すること**。GitHub ActionsのCIが通っても、
  Railway側のビルド・ヘルスチェックが別途失敗することがある（2026-09-27、PR #17〜#24の7件が
  ヘルスチェック失敗で本番に反映されていなかった実例あり。原因は`docs/threat-model.md`ではなく
  `nginx.conf`の`listen`ポート固定。PR #25で修正）
- **上記の「人が確認し忘れる」リスクに対して、2026-10-02（第57回）から自動チェックを追加した**:
  `.github/workflows/verify-railway-deploy.yml`が`master`へのpush後にRailwayの公開GraphQL APIを
  ポーリングし、デプロイが`FAILED`/`CRASHED`になったらGitHub Actions上で失敗として検知する。
  **初回のみ設定が必要**: Railwayダッシュボード > Account Settings > Tokens でアカウントトークンを
  発行し、`gh secret set RAILWAY_TOKEN`でこのリポジトリに登録すること。未設定の間は警告を出すだけで
  スキップする（CIを壊さない設計）
- 手動デプロイしたい場合、RailwayはCLIまたはダッシュボードの「Redeploy」。Vercelは `npx vercel --prod`

## 6. 既知の未対応・積み残し

- 入出庫履歴（`stock_movements`）の閲覧画面がない（データは記録されているのでUIを足すだけで実現可能）
- 同じチームに2人目以降を招待するフローが未実装（サインアップ＝1人1チームのまま。詳細は[認証メモ](auth.md)）
- 在庫のしきい値通知なし
- 数量の更新が「読んでから書く」の2段階で、同時操作に弱い（`inventory.js`の`adjustQuantity`）
- 画面（コンポーネント）の自動テストなし
- チャット機能は Edge Functions へ未移行

質問があれば[仕様書](spec.md)・[使い方マニュアル](manual.md)も合わせて確認してください。

## 7. 改修の記録

- 第99課題: 在庫一覧を検索・カテゴリで絞って0件のとき「条件に合う商品がありません。」と出すように変更（詳細は[引き継ぎ改修メモ](takeover-99.md)）

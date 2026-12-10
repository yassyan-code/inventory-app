import { useEffect, useState } from 'react'
import './App.css'
import { supabase } from './lib/supabaseClient'
import { getMyMembership } from './lib/inventory'
import Auth from './components/Auth'
import ResetPassword from './components/ResetPassword'
import RegisterPanel from './components/RegisterPanel'
import InventoryList from './components/InventoryList'
import ChatPanel from './components/ChatPanel'
import RestockPanel from './components/RestockPanel'

const TABS = {
  SCAN: 'scan',
  LIST: 'list',
  RESTOCK: 'restock',
  CHAT: 'chat',
}

// チャット機能(/api/chat)はVercel Functions前提の実装。
// 本番(Railway, Docker+nginxで静的配信のみ)ではサーバー関数が動かず404/405になるため、
// タブごと非表示にする(コードは残す。Railway対応の作り直しは別課題)。
const CHAT_ENABLED = false

// 再設定リンクで開かれたか（URL ハッシュに recovery トークンが載る）を初期判定する
function hasRecoveryInUrl() {
  return /type=recovery/.test(window.location.hash)
}

function App() {
  const [session, setSession] = useState(null)
  const [checkingSession, setCheckingSession] = useState(true)
  const [recovering, setRecovering] = useState(hasRecoveryInUrl())
  const [membership, setMembership] = useState(null)
  const [tab, setTab] = useState(TABS.SCAN)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setCheckingSession(false)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
      // 再設定リンク経由。専用画面を出し、通常画面には入れない
      if (event === 'PASSWORD_RECOVERY') {
        setRecovering(true)
      }
      if (event === 'SIGNED_OUT') {
        setMembership(null)
        setRecovering(false)
      }
      setSession(newSession)
    })

    return () => listener.subscription.unsubscribe()
  }, [])

  // ログイン後に所属チーム・ロールを取得する
  useEffect(() => {
    if (!session || recovering) {
      setMembership(null)
      return
    }
    let cancelled = false
    getMyMembership()
      .then((m) => {
        if (!cancelled) setMembership(m)
      })
      .catch((err) => {
        console.warn('[membership] 取得に失敗:', err.message)
        if (!cancelled) setMembership(null)
      })
    return () => {
      cancelled = true
    }
  }, [session, recovering])

  const finishRecovery = () => {
    // URL からトークンを除去してログイン画面へ
    window.history.replaceState(null, '', window.location.pathname)
    setRecovering(false)
  }

  if (checkingSession) {
    return <div className="app-loading">読み込み中...</div>
  }

  if (recovering) {
    return (
      <div className="app-shell app-shell--centered">
        <h1>在庫管理アプリ</h1>
        <ResetPassword onDone={finishRecovery} />
      </div>
    )
  }

  if (!session) {
    return (
      <div className="app-shell app-shell--centered">
        <h1>在庫管理アプリ</h1>
        <Auth />
      </div>
    )
  }

  const isAdmin = membership?.isAdmin ?? false

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__title">
          <h1>
            📦 在庫管理アプリ <span className="app-subtitle">for Team</span>
          </h1>
          {membership && (
            <p className="app-team-line">
              <span className="app-team-name">{membership.teamName}</span>
              <span className={isAdmin ? 'role-badge role-badge--admin' : 'role-badge'}>
                {isAdmin ? '管理者' : '一般ユーザー'}
              </span>
            </p>
          )}
        </div>
        <button className="secondary" onClick={() => supabase.auth.signOut()}>
          ログアウト
        </button>
      </header>

      <nav className="tabs" aria-label="画面の切り替え">
        <button
          className={tab === TABS.SCAN ? 'active' : ''}
          aria-current={tab === TABS.SCAN ? 'page' : undefined}
          onClick={() => setTab(TABS.SCAN)}
        >
          スキャン登録
        </button>
        <button
          className={tab === TABS.LIST ? 'active' : ''}
          aria-current={tab === TABS.LIST ? 'page' : undefined}
          onClick={() => setTab(TABS.LIST)}
        >
          在庫一覧
        </button>
        <button
          className={tab === TABS.RESTOCK ? 'active' : ''}
          aria-current={tab === TABS.RESTOCK ? 'page' : undefined}
          onClick={() => setTab(TABS.RESTOCK)}
        >
          補充の提案
        </button>
        {CHAT_ENABLED && (
          <button
            className={tab === TABS.CHAT ? 'active' : ''}
            onClick={() => setTab(TABS.CHAT)}
          >
            チャット
          </button>
        )}
      </nav>

      <main>
        {tab === TABS.SCAN && (
          <RegisterPanel isAdmin={isAdmin} onChanged={() => setRefreshKey((k) => k + 1)} />
        )}
        {tab === TABS.LIST && <InventoryList isAdmin={isAdmin} refreshKey={refreshKey} />}
        {tab === TABS.RESTOCK && <RestockPanel />}
        {CHAT_ENABLED && tab === TABS.CHAT && <ChatPanel />}
      </main>

    </div>
  )
}

export default App

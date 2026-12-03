// 実体は supabase/functions/_shared/ に移した(第96課題)。Edge Function と同じ部品を使うため。
// この api/ (Vercel) は現在使っていないが、既存のテストと将来の再利用のために再エクスポートを残す。
export * from '../../supabase/functions/_shared/chatGuard.js'

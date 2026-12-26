// Online play settings (Supabase project "JERK").
// The publishable key is safe to put in a public website.
// Leave both blank to run in "local test mode" (syncs only between tabs of one browser).
window.JERK_CONFIG = {
  SUPABASE_URL: 'https://wposzpslcjksnfrvasnz.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_xa_mAH4UocQDzaCSro5D8A_OgkLGF6A',
  // How people sign in: 'password' (email + password) or 'code' (a code emailed to them;
  // needs custom SMTP set up in Supabase, see README).
  AUTH_MODE: 'password',
};

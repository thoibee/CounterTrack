/* CounterTrack — deployment settings.
 *
 * Everything in this file is PUBLIC by design (it ships to every browser).
 * Never put a Supabase "service_role" key, a Google client SECRET, or any other
 * private key here. See SETUP.md for where to find each value.
 *
 * Leave a value as the placeholder (or empty) to switch that feature off:
 *   - no Supabase values  -> no sign-in screen; the app runs exactly as before
 *   - no Google client ID -> no Google Drive backup buttons
 */
window.LEDGER_CONFIG = {
  // Supabase  ->  Project Settings > API
  SUPABASE_URL: 'https://ufozeyfnhzvlerqsbsjg.supabase.co',  // project "shop-ledger"
  SUPABASE_ANON_KEY: 'sb_publishable_Ven1SEsMCbocWdtLXl6ZbA_bmPOSKRp',  // publishable key (public by design)

  // Google Cloud Console  ->  APIs & Services > Credentials > OAuth client ID (Web application)
  // Used for the Google Drive backup. (Google *sign-in* is configured inside Supabase.)
  GOOGLE_CLIENT_ID: '167629211876-a1fj0o1dev2p9jhssrja0i1n5uul29t9.apps.googleusercontent.com',

  // Show email + phone sign-in? Phone sign-in needs an SMS provider in Supabase (paid).
  ENABLE_EMAIL: true,
  ENABLE_PHONE: false,
  ENABLE_GOOGLE_SIGNIN: true,

  // Added in front of phone numbers typed without a country code.
  DEFAULT_COUNTRY_CODE: '+91',

  // How many dated backups to keep in Google Drive (older ones are removed).
  DRIVE_KEEP_BACKUPS: 30
};

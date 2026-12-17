// Keeps the Google Drive permission on the server, so the app never has to pop up again.
// Secret needed (Supabase > Edge Functions > Secrets): GOOGLE_CLIENT_SECRET
import { createClient } from 'npm:@supabase/supabase-js@2';

const CLIENT_ID = '167629211876-a1fj0o1dev2p9jhssrja0i1n5uul29t9.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const google = async (params: Record<string, string>) => {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams(params) });
  return await r.json();
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const secret = Deno.env.get('GOOGLE_CLIENT_SECRET');
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const { data: { user } } = await db.auth.getUser(jwt);
  if (!user) return reply({ error: 'Sign in first.' }, 401);
  if (!secret) return reply({ configured: false });

  const body = await req.json().catch(() => ({}));
  const app = { client_id: CLIENT_ID, client_secret: secret };
  const table = () => db.from('drive_tokens');
  const { data: row, error } = await table().select('refresh_token').eq('user_id', user.id).maybeSingle();
  if (error) return reply({ error: 'Could not read the saved connection.' }, 500);

  if (body.action === 'status') return reply({ configured: true, connected: !!row });

  if (body.action === 'connect') {
    const code = String(body.code || '');
    let t = await google({ ...app, code, grant_type: 'authorization_code', redirect_uri: 'postmessage' });
    if (t.error === 'redirect_uri_mismatch') {
      t = await google({ ...app, code, grant_type: 'authorization_code', redirect_uri: req.headers.get('origin') || '' });
    }
    if (!t.access_token) return reply({ error: t.error_description || t.error || 'Google refused the connection.' }, 400);
    if (!String(t.scope || '').split(' ').includes(SCOPE)) return reply({ error: 'Google Drive access was not ticked. Try again and allow it.' }, 400);
    if (t.refresh_token) {
      const { error: e } = await table().upsert({ user_id: user.id, refresh_token: t.refresh_token, updated_at: new Date().toISOString() });
      if (e) return reply({ error: 'Could not save the connection.' }, 500);
    } else if (!row) {
      // Google only hands out a long-lasting key on a fresh approval: clear the old one and ask once more.
      await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: t.access_token }) });
      return reply({ configured: true, retry: true });
    }
    return reply({ configured: true, connected: true, access_token: t.access_token, expires_in: t.expires_in });
  }

  if (body.action === 'token') {
    if (!row) return reply({ configured: true, connected: false });
    const t = await google({ ...app, refresh_token: row.refresh_token, grant_type: 'refresh_token' });
    if (t.error === 'invalid_grant') { await table().delete().eq('user_id', user.id); return reply({ configured: true, connected: false }); }
    if (!t.access_token) return reply({ error: t.error_description || t.error || 'Google did not answer.' }, 502);
    return reply({ configured: true, connected: true, access_token: t.access_token, expires_in: t.expires_in });
  }
  return reply({ error: 'Unknown action.' }, 400);
});

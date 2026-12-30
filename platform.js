/* © 2026 thoibee. All rights reserved. No copying or reuse without written permission. */
/* CounterTrack — platform layer: sign-in (Supabase) + Google Drive backup.
 *
 * Loaded before the app. It does nothing unless config.js has real values:
 *   - no Supabase values  -> no sign-in; app boots straight away (unchanged behaviour)
 *   - no Google client ID -> no Drive buttons
 * The app calls Platform.start(boot), Platform.cards() (Settings page) and merges Platform.acts
 * into its click handlers. Your ledger data itself stays in this browser's localStorage,
 * stored separately for each signed-in account.
 */
(function () {
  'use strict';
  const C = window.LEDGER_CONFIG || {};
  const real = v => !!v && !/YOUR_/.test(String(v));
  const authOn = real(C.SUPABASE_URL) && real(C.SUPABASE_ANON_KEY);
  const driveOn = real(C.GOOGLE_CLIENT_ID);
  if (!authOn && !driveOn) return; // nothing configured: leave the app exactly as it is

  const SB_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
  const GIS_URL = 'https://accounts.google.com/gsi/client';
  // a hidden, app-only folder for backups, plus the files this app creates itself (the Google Sheet copy)
  const SCOPE = 'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file';
  const NS = { id: '' };
  let sb = null, user = null, bootFn = null, booted = false, pendingRecovery = false;

  /* ---------- tiny helpers ---------- */
  const q = s => document.querySelector(s);
  const E = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    return (loaded[src] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true; s.onload = res;
      s.onerror = () => { delete loaded[src]; rej(new Error('load failed: ' + src)); };
      document.head.appendChild(s);
    }));
  }
  const say = m => { try { toast(m); } catch (e) { /* app not ready */ } };
  const phoneN = v => {
    v = String(v || '').replace(/[\s\-()]/g, '');
    if (!v) return '';
    if (v[0] === '+') return v;
    if (v.slice(0, 2) === '00') return '+' + v.slice(2);
    return (C.DEFAULT_COUNTRY_CODE || '+91') + v.replace(/^0+/, '');
  };
  const phoneOk = v => /^\+\d{8,15}$/.test(v);

  /* ---------- per-account local storage ----------
     The app stores everything under "pcledger.*". Once someone is signed in, those keys are
     transparently stored as "pcledger.u<userId>.*" so two accounts on one browser never mix. */
  if (authOn) {
    const P = Storage.prototype, gi = P.getItem, si = P.setItem, ri = P.removeItem;
    const key = x => (NS.id && typeof x === 'string' && x.indexOf('pcledger.') === 0) ? 'pcledger.u' + NS.id + '.' + x.slice(9) : x;
    P.getItem = function (x) { return gi.call(this, this === window.localStorage ? key(x) : x); };
    P.setItem = function (x, v) { return si.call(this, this === window.localStorage ? key(x) : x, v); };
    P.removeItem = function (x) { return ri.call(this, this === window.localStorage ? key(x) : x); };
  }

  /* ---------- styles for the sign-in screen ---------- */
  const st = document.createElement('style');
  st.textContent = `
#unsynced{position:sticky;top:calc(8px + env(safe-area-inset-top));z-index:20;background:var(--surface)}
#auth{position:fixed;inset:0;z-index:2000;background:var(--bg);display:flex;justify-content:center;overflow-x:hidden;overflow-y:auto;overscroll-behavior:none;padding:0 20px calc(28px + env(safe-area-inset-bottom))}
#auth .au-card{position:relative;z-index:1;width:100%;max-width:360px;margin:0 auto;min-height:100%;box-sizing:border-box;display:flex;flex-direction:column;background:none;border:0;border-radius:0;padding:0;box-shadow:none;animation:auIn .35s cubic-bezier(.2,.7,.2,1)}
#auth .au-top{flex:1;display:flex;flex-direction:column;justify-content:center;min-height:150px}
#auth .au-bot{padding-top:24px}
@keyframes auIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
#auth .au-brand{display:block;width:132px;height:auto;margin:0 auto 14px}
#auth .sub{margin:0 0 8px;text-align:center;color:var(--muted);font-size:15px}
#auth .au-pill{width:100%;min-height:50px;border-radius:99px;justify-content:center;gap:10px;display:flex;align-items:center;font-size:15px;font-weight:600;margin-bottom:10px}
#auth .au-g{background:#fff!important;color:#1f1f1f!important;border:1px solid rgba(0,0,0,.12)!important}
#auth .au-pill{position:relative}
#auth .au-last{position:absolute;right:22px;top:0;transform:translateY(-50%);font-style:normal;font-size:10px;line-height:1;font-weight:700;letter-spacing:.02em;padding:4px 8px;border-radius:99px;background:var(--accent);color:var(--accent-ink);box-shadow:0 0 0 3px var(--bg);pointer-events:none}
#auth .au-g .au-last{background:var(--accent);color:var(--accent-ink)}
#auth .au-em{background:color-mix(in srgb,var(--ink) 10%,transparent);color:var(--ink)}
#auth .btn.au-pill,#auth .btn.au-go{box-shadow:none!important;background-image:none!important;border:0!important}
#auth .btn.au-g{background:#fff!important;color:#1f1f1f!important}
#auth .btn.au-em{background:color-mix(in srgb,var(--ink) 12%,transparent)!important;color:var(--ink)!important}
#auth .btn.au-go{background:var(--accent)!important;color:var(--accent-ink)!important}
#auth .btn.au-pill:active,#auth .btn.au-go:active,#auth .btn.au-pill.pressed,#auth .btn.au-go.pressed{box-shadow:none!important;transform:scale(.97)!important;filter:brightness(.94)}
#auth .au-or{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:12px;margin:16px 0}
#auth .au-or:before,#auth .au-or:after{content:"";height:1px;background:var(--line);flex:1}
#auth .seg{margin-bottom:14px}
#auth form{margin-top:14px;animation:auIn .25s cubic-bezier(.2,.7,.2,1)}
#auth .au-go{width:100%;justify-content:center;min-height:48px;border-radius:99px;margin-top:4px;font-weight:600}
#auth .au-msg{font-size:13px;margin:8px 0 0;min-height:18px;text-align:center}
#auth .au-msg.err{color:var(--out)}#auth .au-msg.ok{color:var(--in)}
#auth .au-sw{margin:18px 0 0;font-size:13px;color:var(--muted);text-align:center}
#auth .au-sw a{color:var(--accent);cursor:pointer;text-decoration:none;font-weight:500}
#auth .au-sw a:hover{text-decoration:underline}
`;
  document.head.appendChild(st);

  /* ---------- sign-in screen ---------- */
  const A = { form: false, mode: 'in', method: 'email', msg: '', err: '', busy: false, phone: '', ident: '', loading: true };
  const GLOGO = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';

  const lastGet = () => { try { return localStorage.getItem('ct.lastSignIn') || ''; } catch (e) { return ''; } };
  const lastSet = v => { try { localStorage.setItem('ct.lastSignIn', v); } catch (e) { } };

  function drawAuth() {
    let el = q('#auth');
    if (!el) { el = document.createElement('div'); el.id = 'auth'; document.body.appendChild(el); }
    const m = A.mode, ph = A.method === 'phone';
    const both = C.ENABLE_EMAIL !== false && C.ENABLE_PHONE === true;
    if (!both) A.method = C.ENABLE_PHONE === true && C.ENABLE_EMAIL === false ? 'phone' : 'email';
    const title = { in: 'Sign in to continue', up: 'Create your account', otp: 'Enter the code we sent you', forgot: 'Reset your password' }[m];
    let fields = '';
    if (A.loading) {
      el.innerHTML = '<div class="au-card"><img class="au-brand" src="icons/logo.png" alt="CounterTrack"><p class="sub">Loading…</p></div>'; return;
    }
    if (m === 'otp') {
      fields = `<p class="sub" style="margin-top:-8px">A 6-digit code was sent to <b>${E(A.phone)}</b>.</p><label class="fld"><span>Code</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required autofocus></label>`;
    } else {
      const idf = (m === 'forgot' || A.method === 'email')
        ? `<label class="fld"><span>Email</span><input name="ident" type="email" autocomplete="email" value="${E(A.ident)}" required autofocus></label>`
        : `<label class="fld"><span>Phone number</span><input name="ident" type="tel" autocomplete="tel" placeholder="${E(C.DEFAULT_COUNTRY_CODE || '+91')} 98765 43210" value="${E(A.ident)}" required autofocus></label>`;
      fields = idf;
      if (m === 'in') fields += '<label class="fld"><span>Password</span><input name="pw" type="password" autocomplete="current-password" required></label>';
      if (m === 'up') fields += '<label class="fld"><span>Password (8+ characters)</span><input name="pw" type="password" autocomplete="new-password" minlength="8" required></label><label class="fld"><span>Confirm password</span><input name="pw2" type="password" autocomplete="new-password" minlength="8" required></label>';
    }
    const go = { in: 'Sign in', up: 'Create account', otp: 'Verify', forgot: 'Send reset link' }[m];
    const links = m === 'in'
      ? `<a data-au="forgot">Forgot password?</a> · <a data-au="up">Create an account</a>`
      : m === 'otp' ? `<a data-au="resend">Resend code</a> · <a data-au="in">Back</a>`
        : m === 'up' ? `Already have an account? <a data-au="in">Sign in</a>` : `<a data-au="in">Back to sign in</a>`;
    const gOn = C.ENABLE_GOOGLE_SIGNIN !== false && (m === 'in' || m === 'up');
    const showF = !gOn || A.form || !!(A.err || A.msg);
    el.innerHTML = `<div class="au-card"><div class="au-top"><img class="au-brand" src="icons/logo.png" alt="CounterTrack">${m === 'in' ? '' : `<p class="sub">${title}</p>`}</div><div class="au-bot">
      ${gOn ? `<button type="button" class="btn au-pill au-g" data-au="google">${GLOGO}<span>Continue with Google</span>${lastGet() === 'google' ? '<em class="au-last">Last used</em>' : ''}</button>${showF ? '<div class="au-or"><span>or</span></div>' : `<button type="button" class="btn au-pill au-em" data-au="form"><span>Continue with email</span>${lastGet() === 'email' ? '<em class="au-last">Last used</em>' : ''}</button>`}` : ''}
      ${showF ? `${both && (m === 'in' || m === 'up') ? `<div class="seg"><button type="button" class="${!ph ? 'on' : ''}" data-au="m-email">Email</button><button type="button" class="${ph ? 'on' : ''}" data-au="m-phone">Phone</button></div>` : ''}
      <form id="auF" novalidate>${fields}<div class="au-msg ${A.err ? 'err' : 'ok'}" role="status">${E(A.err || A.msg)}</div>
      <button class="btn pri au-go" type="submit" ${A.busy ? 'disabled' : ''}>${A.busy ? 'Please wait…' : go}</button></form>` : ''}
      <p class="au-sw">${links}</p><p class="au-sw" style="font-size:11px;margin-top:10px">© 2026 thoibee. All rights reserved.</p></div></div>`;
  }

  function busyUI(on, label) {
    A.busy = on; const b = q('#auF .au-go'); if (!b) return;
    b.disabled = on; if (on) { b.dataset.l = b.textContent; b.textContent = 'Please wait…'; } else if (b.dataset.l) b.textContent = b.dataset.l;
  }
  // Updates the message in place (keeps what the person typed). Pass redraw=true when the screen itself changes.
  function setMsg(ok, m, redraw) {
    A.err = ok ? '' : m; A.msg = ok ? m : ''; A.busy = false;
    const el = q('#auF .au-msg');
    if (redraw || !el) { drawAuth(); return; }
    el.className = 'au-msg ' + (ok ? 'ok' : 'err'); el.textContent = m; busyUI(false);
  }
  function nice(e) {
    const m = (e && (e.message || e.error_description)) || 'Something went wrong. Please try again.';
    if (/invalid login/i.test(m)) return 'That email/phone and password don’t match.';
    if (/email not confirmed/i.test(m)) return 'Please confirm your email first — check your inbox for the link.';
    if (/already registered|already been registered/i.test(m)) return 'An account with this email/phone already exists. Try signing in.';
    return m;
  }

  async function submitAuth(f) {
    if (!sb && sbReady) await sbReady;
    const m = A.mode, v = n => (f[n] ? f[n].value.trim() : '');
    A.err = ''; A.msg = '';
    if (m !== 'otp') A.ident = v('ident');
    try {
      if (m === 'otp') {
        if (!v('code')) return setMsg(false, 'Enter the code.');
        busyUI(true);
        const { error } = await sb.auth.verifyOtp({ phone: A.phone, token: v('code'), type: 'sms' });
        if (error) throw error;
        return; // onAuthStateChange -> enter()
      }
      const email = A.method === 'email' || m === 'forgot';
      let id = email ? v('ident') : phoneN(v('ident'));
      if (email && !/^\S+@\S+\.\S+$/.test(id)) return setMsg(false, 'Enter a valid email address.');
      if (!email && !phoneOk(id)) return setMsg(false, 'Enter your phone number with country code, e.g. ' + (C.DEFAULT_COUNTRY_CODE || '+91') + ' 98765 43210.');
      const cred = email ? { email: id } : { phone: id };
      if (m === 'forgot') {
        busyUI(true);
        const { error } = await sb.auth.resetPasswordForEmail(id, { redirectTo: location.origin + location.pathname });
        if (error) throw error;
        A.mode = 'in'; return setMsg(true, 'If that email has an account, a reset link is on its way.', true);
      }
      const pw = f.pw.value;
      if (m === 'up') {
        if (pw.length < 8) return setMsg(false, 'Use at least 8 characters for the password.');
        if (pw !== f.pw2.value) return setMsg(false, 'The two passwords don’t match.');
        busyUI(true);
        const opt = email ? { ...cred, password: pw, options: { emailRedirectTo: location.origin + location.pathname } } : { ...cred, password: pw };
        const { data, error } = await sb.auth.signUp(opt);
        if (error) throw error;
        if (data && data.session) return; // confirmations are off: signed in already
        if (email) { A.mode = 'in'; return setMsg(true, 'Almost there — we sent a confirmation link to ' + id + '. Click it, then sign in.', true); }
        A.phone = id; A.mode = 'otp'; return setMsg(true, '', true);
      }
      if (!pw) return setMsg(false, 'Enter your password.');
      busyUI(true);
      const { error } = await sb.auth.signInWithPassword({ ...cred, password: pw });
      if (error) throw error;
      lastSet('email');
    } catch (e) { setMsg(false, nice(e)); }
  }

  document.addEventListener('submit', ev => { if (ev.target.id === 'auF') { ev.preventDefault(); if (!A.busy) submitAuth(ev.target); } });
  document.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-au]'); if (!b) return;
    const k = b.dataset.au; ev.preventDefault();
    if (!sb) { if (!sbReady) return; await sbReady; }
    if (k === 'google') {
      lastSet('google');
      try { const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }); if (error) throw error; }
      catch (e) { setMsg(false, nice(e)); }
    } else if (k === 'm-email' || k === 'm-phone') { A.method = k === 'm-phone' ? 'phone' : 'email'; A.ident = ''; A.err = A.msg = ''; drawAuth(); }
    else if (k === 'resend') {
      const { error } = await sb.auth.resend({ type: 'sms', phone: A.phone }); setMsg(!error, error ? nice(error) : 'A new code was sent.');
    } else if (k === 'form') { A.form = true; drawAuth(); const i = q('#auF input'); if (i) i.focus(); }
    else { A.mode = k; if (k !== 'in') A.form = true; A.err = A.msg = ''; drawAuth(); }
  });

  function enter(sess) {
    if (booted) return;
    booted = true; user = sess.user; NS.id = user.id;
    const el = q('#auth'); if (el) el.remove();
    (async () => {
      if (syncOn) { try { await Promise.race([initialSync(), new Promise((_, j) => setTimeout(() => j(new Error('slow')), 8000))]); } catch (e) { } }
      bootFn();
      if (syncOn) startLive();
    })();
    if (pendingRecovery) { pendingRecovery = false; setTimeout(() => passwordModal(true), 400); }
  }

  function devTheme() { if (booted) return; try { document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch (e) { } }
  devTheme(); try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', devTheme); } catch (e) { }
  let sbReady = null;
  // signed in on this device before, or just coming back from Google or an email link
  function expectSession() {
    try { if (/[?&#](code|access_token)=/.test(location.search + location.hash)) return true; return Object.keys(localStorage).some(k => /^sb-.*-auth-token$/.test(k)); }
    catch (e) { return false; }
  }
  async function start(boot) {
    bootFn = boot;
    if (driveOn) loadScript(GIS_URL).catch(() => { }); // preload so the Google popup opens straight from a click
    if (!authOn) { boot(); return; }
    // One screen only: someone already signed in keeps the start logo; anyone else gets the sign-in screen at once.
    if (!expectSession()) { A.loading = false; drawAuth(); }
    let up; sbReady = new Promise(r => { up = r; });
    try { await loadScript(SB_URL); } catch (e) { A.loading = false; setMsg(false, 'Couldn’t load the sign-in service. Check your connection and reload.', true); return; }
    sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    sb.auth.onAuthStateChange((ev, sess) => {
      if (ev === 'PASSWORD_RECOVERY') { if (booted) passwordModal(true); else pendingRecovery = true; }
      if (ev === 'SIGNED_OUT' && booted) location.reload();
      if (sess && !booted && (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION')) enter(sess);
      if (sess && booted) user = sess.user;
    });
    up();
    const { data } = await sb.auth.getSession();
    A.loading = false;
    if (data && data.session) enter(data.session); else if (!booted && !q('#auth')) drawAuth();
  }

  /* ---------- Settings: account ---------- */
  async function refreshUser() { try { const { data } = await sb.auth.getUser(); if (data && data.user) user = data.user; } catch (e) { } try { render(); } catch (e) { } }
  function passwordModal(recovery) {
    formModal(recovery ? 'Set a new password' : (user && user.app_metadata && user.app_metadata.provider === 'google' ? 'Set a password' : 'Change password'),
      `<label class="fld"><input name="p1" type="password" aria-label="New password" placeholder="New password (8+ characters)" autocomplete="new-password" required></label>
       <label class="fld"><input name="p2" type="password" aria-label="Confirm new password" placeholder="Confirm new password" autocomplete="new-password" required></label>`,
      f => {
        const a = f.p1.value; if (a.length < 8) return 'Use at least 8 characters.'; if (a !== f.p2.value) return 'The two passwords don’t match.';
        (async () => { const { error } = await sb.auth.updateUser({ password: a }); say(error ? nice(error) : 'Password updated'); })();
      }, '', 'Update password');
  }
  function emailModal() {
    formModal('Change email', `<label class="fld"><input name="e" type="email" aria-label="New email" placeholder="New email" autocomplete="email" required></label>
      <p class="hint">We’ll email a confirmation link. Your sign-in email changes once you click it (you may be asked to confirm from your old address too).</p>`,
      f => {
        const v = f.e.value.trim(); if (!/^\S+@\S+\.\S+$/.test(v)) return 'Enter a valid email address.';
        (async () => { const { error } = await sb.auth.updateUser({ email: v }, { emailRedirectTo: location.origin + location.pathname }); say(error ? nice(error) : 'Confirmation link sent to ' + v); })();
      }, '', 'Send confirmation');
  }
  function phoneModal() {
    formModal('Change phone number', `<label class="fld"><input name="p" type="tel" aria-label="New phone number" autocomplete="tel" placeholder="New phone number, e.g. ${E(C.DEFAULT_COUNTRY_CODE || '+91')} 98765 43210" required></label>
      <p class="hint">We’ll text a 6-digit code to confirm the number.</p>`,
      f => {
        const v = phoneN(f.p.value); if (!phoneOk(v)) return 'Enter the number with country code.';
        (async () => {
          const { error } = await sb.auth.updateUser({ phone: v }); if (error) return say(nice(error));
          formModal('Confirm phone number', `<p>Enter the code sent to <b>${E(v)}</b>.</p><label class="fld"><input name="c" inputmode="numeric" aria-label="Code" placeholder="Code" autocomplete="one-time-code" required></label>`,
            g => {
              const c = g.c.value.trim(); if (!c) return 'Enter the code.';
              (async () => { const { error: e2 } = await sb.auth.verifyOtp({ phone: v, token: c, type: 'phone_change' }); say(e2 ? nice(e2) : 'Phone number updated'); if (!e2) refreshUser(); })();
            }, '', 'Confirm');
        })();
      }, '', 'Send code');
  }

  /* ---------- Settings: Google Drive backup ---------- */
  let tok = null, tokExp = 0, busy = false;
  const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
  /* The "drive-token" Edge Function keeps a long-lasting Google permission for the signed-in account.
     server: 'yes' connected · 'no' needs connecting once · 'off' not set up (use the browser-only way) */
  let server = '';
  const keep = r => { tok = r.access_token; tokExp = Date.now() + (+r.expires_in || 3600) * 1000; return tok; };
  async function ask(body) {
    const { data, error } = await sb.functions.invoke('drive-token', { body });
    if (error) { let m = ''; try { m = (await error.context.json()).error; } catch (e) { } throw new Error(m || 'couldn’t reach your account. Check your connection.'); }
    server = data.configured === false ? 'off' : data.connected ? 'yes' : 'no';
    return data;
  }
  async function checkDrive() {
    if (!sb || !driveOn) return;
    try { await ask({ action: 'status' }); if (!uiBusy() && location.hash === '#tools') render(); } catch (e) { }
  }
  function connect() { // must open the Google window straight from the tap, so nothing is awaited before it
    return new Promise((res, rej) => {
      if (!window.google || !google.accounts || !google.accounts.oauth2) return rej(new Error('Google services didn’t load. Check your connection and try again.'));
      google.accounts.oauth2.initCodeClient({
        client_id: C.GOOGLE_CLIENT_ID, scope: SCOPE, ux_mode: 'popup',
        ...(user && user.email ? { login_hint: user.email } : {}),
        callback: async r => {
          try {
            if (r.error) throw new Error(r.error_description || r.error);
            const d = await ask({ action: 'connect', code: r.code });
            if (d.retry) throw new Error('almost done. Tap “Back up now” once more to finish connecting.');
            res(keep(d));
          } catch (e) { rej(e); }
        },
        error_callback: e => rej(Object.assign(new Error('cancelled'), { cancelled: true, type: e && e.type }))
      }).requestCode();
    });
  }
  async function token(silent) {
    if (tok && Date.now() < tokExp - 60000) return tok;
    if (sb && user) {
      if (server === 'no' && !silent) return connect();
      if (server !== 'off') {
        try {
          const d = await ask({ action: 'token' });
          if (d.access_token) return keep(d);
          if (server === 'no') { if (silent) throw new Error('needs-reconnect'); throw new Error('tap “Back up now” again to connect Google.'); }
        } catch (e) { if (silent || server) throw e; }
      }
    }
    return browserToken(silent);
  }
  function browserToken(silent) {
    return new Promise((res, rej) => {
      if (!window.google || !google.accounts || !google.accounts.oauth2) return rej(new Error('Google services didn’t load. Check your connection and try again.'));
      const to = silent ? setTimeout(() => rej(new Error('needs-reconnect')), 12000) : 0;
      google.accounts.oauth2.initTokenClient({
        client_id: C.GOOGLE_CLIENT_ID, scope: SCOPE,
        callback: r => { clearTimeout(to); if (r.error) rej(new Error(r.error_description || r.error)); else { tok = r.access_token; tokExp = Date.now() + (+r.expires_in || 3600) * 1000; res(tok); } },
        error_callback: e => { clearTimeout(to); rej(Object.assign(new Error('cancelled'), { cancelled: true, type: e && e.type })); }
      }).requestAccessToken({ ...(user && user.email ? { login_hint: user.email } : {}), ...(silent ? { prompt: '' } : {}) });
    });
  }
  async function dfetch(url, opt, silent) {
    opt = opt || {};
    const t = await token(silent);
    const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + t } });
    if (r.status === 401) tok = null;
    if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (e) { } throw new Error(m || 'HTTP ' + r.status); }
    return r;
  }
  async function dList(silent) {
    const qs = encodeURIComponent("name contains 'countertrack-backup-' and trashed=false");
    const r = await dfetch(`${API}/files?spaces=appDataFolder&q=${qs}&orderBy=modifiedTime%20desc&pageSize=100&fields=files(id,name,modifiedTime,size)`, {}, silent);
    return (await r.json()).files || [];
  }
  async function dPut(name, text, id, silent) {
    const b = 'ledger' + Math.random().toString(36).slice(2);
    const meta = id ? { name } : { name, parents: ['appDataFolder'] };
    const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${b}--`;
    await dfetch(id ? `${UP}/files/${id}?uploadType=multipart` : `${UP}/files?uploadType=multipart`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body }, silent);
  }
  const dErr = e => e && e.cancelled ? 'Google sign-in was cancelled.' : 'Google Drive: ' + ((e && e.message) || 'something went wrong.');
  const fmtWhen = iso => { try { return new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return iso; } };

  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };
  const autoOn = () => lsGet('pcledger.driveAuto') === '1';
  async function driveBackup(auto) {
    auto = auto === true;
    if (busy) return; busy = true;
    try {
      const text = JSON.stringify({ app: 'pc-ledger', v: 1, exported: new Date().toISOString(), docs: S.docs });
      const files = await dList(auto);           // first await: the Google popup is opened from the click
      if (!auto) say('Backing up to Google Drive…');
      const name = `countertrack-backup-${today()}.json`, same = files.find(f => f.name === name);
      await dPut(name, text, same && same.id, auto);
      const keep = Math.max(1, +C.DRIVE_KEEP_BACKUPS || 30), rest = files.filter(f => !same || f.id !== same.id);
      for (const f of rest.slice(Math.max(0, keep - 1))) { try { await dfetch(`${API}/files/${f.id}`, { method: 'DELETE' }, auto); } catch (e) { } }
      lsSet('pcledger.driveLast', new Date().toISOString()); lsSet('pcledger.driveErr', '');
      if (!auto) { lsSet('pcledger.driveAuto', '1'); say('Backed up to Google Drive. Automatic backup is on.'); }
      if (!q('#modal') || !q('#modal').innerHTML) render();
    } catch (e) {
      if (auto) lsSet('pcledger.driveErr', '1'); else say(dErr(e));
      if (!q('#modal') || !q('#modal').innerHTML) { try { render(); } catch (x) { } }
    } finally { busy = false; }
  }
  /* ---------- Google Sheet copy: a readable sheet in My Drive, rewritten after changes ---------- */
  const SHEET_NAME = 'CounterTrack ledger';
  const sheetOn = () => lsGet('pcledger.sheetOn') === '1';
  let shT = 0, shBusy = false;
  /* Creates the sheet the first time, then replaces its contents. Found by a tag, so every device uses the same one. */
  async function putSheet(tag, name, file, silent) {
    const find = encodeURIComponent(`appProperties has { key='countertrack' and value='${tag}' } and trashed=false`);
    const found = (await (await dfetch(`${API}/files?q=${find}&orderBy=createdTime&fields=files(id)`, {}, silent)).json()).files || [];
    const id = found[0] && found[0].id;
    const meta = id ? {} : { name, mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { countertrack: tag } };
    const b = 'ledger' + Math.random().toString(36).slice(2);
    const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${file.type}\r\n\r\n`, file, `\r\n--${b}--`]);
    const r = await dfetch(`${UP}/files${id ? '/' + id : ''}?uploadType=multipart&fields=id`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body }, silent);
    return (await r.json()).id;
  }
  async function sheetWrite(silent) {
    const file = ledgerXlsx();
    if (!file) return false; // an empty ledger never overwrites the sheet
    lsSet('pcledger.sheetId', await putSheet('ledger', SHEET_NAME, file, silent));
    const vendors = vendorXlsx();
    if (vendors) lsSet('pcledger.vendorId', await putSheet('vendors', 'CounterTrack vendor ledgers', vendors, silent));
    lsSet('pcledger.sheetLast', new Date().toISOString());
    return true;
  }
  async function sheetUpdate(auto) {
    if (shBusy) { scheduleSheet(); return; }
    shBusy = true;
    try {
      lsSet('pcledger.sheetDirty', '0'); // a change made while uploading sets it again
      const done = await sheetWrite(auto);
      lsSet('pcledger.sheetErr', '');
      if (!auto) say(done ? 'Google Sheet updated.' : 'There are no entries to put in the sheet yet.');
    } catch (e) {
      lsSet('pcledger.sheetDirty', '1'); lsSet('pcledger.sheetErr', '1');
      if (!auto) say(dErr(e));
    } finally { shBusy = false; if (!q('#modal') || !q('#modal').innerHTML) { try { render(); } catch (x) { } } }
  }
  function scheduleSheet(ms) {
    if (!driveOn || !sheetOn()) return;
    lsSet('pcledger.sheetDirty', '1');
    clearTimeout(shT); shT = setTimeout(() => sheetUpdate(true), ms == null ? 15000 : ms);
  }
  async function sheetStart() { // from a tap: asks Google first, so its window is allowed to open
    try {
      tok = null;
      if (sb && user && server !== 'off') await connect(); else await browserToken(false);
    } catch (e) { say(dErr(e)); return; }
    lsSet('pcledger.sheetOn', '1');
    say('Making your Google Sheet…');
    sheetUpdate(false);
  }
  const sheetStop = () => { lsSet('pcledger.sheetOn', '0'); clearTimeout(shT); render(); say('The sheet stays in your Drive, but it will not update any more.'); };
  function sheetCard() {
    const on = sheetOn(), id = lsGet('pcledger.sheetId'), vid = lsGet('pcledger.vendorId'), last = lsGet('pcledger.sheetLast'), bad = on && lsGet('pcledger.sheetErr') === '1';
    return `<div class="card pad" style="margin-bottom:16px"><h2 style="margin-bottom:6px">Google Sheet copy</h2>
      <p class="sub" style="margin-top:0">${on ? (last ? 'Last updated: <b>' + E(fmtWhen(last)) + '</b>' : 'Not written yet.') + (bad ? ' <span style="color:var(--bad,#c0392b)">— could not update, tap “Reconnect”</span>' : '') : 'A readable copy of all your entries in your Google Drive, updated after every change. Don’t type in it: it gets rewritten.'}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${on ? `${id ? `<a class="btn pri" href="https://docs.google.com/spreadsheets/d/${E(id)}" target="_blank" rel="noopener">Open sheet</a>` : ''}${vid ? `<a class="btn" href="https://docs.google.com/spreadsheets/d/${E(vid)}" target="_blank" rel="noopener">Open vendor ledgers</a>` : ''}<button class="btn" data-act="${bad ? 'sheetStart' : 'sheetNow'}">${bad ? 'Reconnect' : 'Update now'}</button><button class="btn" data-act="sheetStop">Turn off</button>` : '<button class="btn pri" data-act="sheetStart">Create Google Sheet</button>'}</div></div>`;
  }

  let abT = 0;
  function scheduleBackup(ms) {
    if (!driveOn || !autoOn()) return;
    clearTimeout(abT); abT = setTimeout(function go() { if (busy) { abT = setTimeout(go, 5000); return; } driveBackup(true); }, ms == null ? 60000 : ms);
  }
  function toggleAuto() {
    if (autoOn()) { lsSet('pcledger.driveAuto', '0'); clearTimeout(abT); render(); say('Automatic backup is off.'); }
    else driveBackup(false);
  }
  async function driveRestore() {
    if (busy) return; busy = true;
    try {
      const files = await dList();
      if (!files.length) { say('No backups found in this Google account yet.'); return; }
      formModal('Restore from Google Drive',
        `<p>Choose a backup. You’ll see what it contains before anything is changed.</p>
         <label class="fld"><span>Backup</span><select name="bk">${files.map(f => `<option value="${E(f.id)}">${E(fmtWhen(f.modifiedTime))} · ${Math.max(1, Math.round((+f.size || 0) / 1024))} KB</option>`).join('')}</select></label>`,
        f => {
          const id = f.bk.value;
          (async () => {
            try {
              say('Reading backup…');
              const r = await dfetch(`${API}/files/${id}?alt=media`);
              restoreFlow(JSON.parse(await r.text()));
            } catch (e) { say(e instanceof SyntaxError ? 'That backup file is damaged.' : dErr(e)); }
          })();
        }, '', 'Continue');
    } catch (e) { say(dErr(e)); } finally { busy = false; }
  }

  /* ---------- live sync (Supabase table "ledger_docs") ----------
     Every change is sent to your account straight away and pushed to your other devices.
     Changes made offline wait in a queue and are sent when the connection returns. */
  const syncOn = authOn;
  const SYNC = { state: 'off', q: [], cursor: '', ch: null, flushing: false, deferred: false, t: 0, leaving: false };
  const loadQ = () => { try { SYNC.q = JSON.parse(lsGet('pcledger.syncq') || '[]') || []; } catch (e) { SYNC.q = []; } };
  const saveQ = () => lsSet('pcledger.syncq', JSON.stringify(SYNC.q));
  const isO = v => v && typeof v === 'object' && !Array.isArray(v);
  const dm = (a, b) => { const r = isO(a) ? JSON.parse(JSON.stringify(a)) : {}; for (const k in b) r[k] = isO(b[k]) && isO(r[k]) ? dm(r[k], b[k]) : JSON.parse(JSON.stringify(b[k])); return r; };
  const setSync = st => { SYNC.state = st; try { if (typeof status === 'function') status(); } catch (e) { } unsynced(); };
  /* A strip at the top while anything saved here has not reached the account yet. A normal save uploads
     in a moment, so it only appears when offline, after a failed upload, or after 4 seconds of waiting. */
  let waitSince = 0, waitT = 0;
  function unsynced() {
    clearTimeout(waitT);
    let el = q('#unsynced');
    if (!SYNC.q.length) { waitSince = 0; if (el) el.remove(); return; }
    if (!waitSince) waitSince = Date.now();
    const left = waitSince + 4000 - Date.now();
    if (!el && navigator.onLine && SYNC.state !== 'off' && left > 0) { waitT = setTimeout(unsynced, left + 50); return; }
    if (!el) {
      const b = q('#banner'); if (!b) return;
      el = document.createElement('div'); el.id = 'unsynced'; el.className = 'banner warn'; el.setAttribute('role', 'status');
      b.parentNode.insertBefore(el, b);
    }
    el.innerHTML = '<b>Not backed up yet.</b> Saved on this device. ' + (navigator.onLine ? 'Still trying to upload.' : 'It will upload when you’re back online.');
  }
  async function rows(since) {
    let qy = sb.from('ledger_docs').select('doc_id,data,updated_at').order('updated_at', { ascending: true }).limit(1000);
    if (since) qy = qy.gt('updated_at', since);
    const { data, error } = await qy; if (error) throw error; return data || [];
  }
  const bump = r => { if (r.updated_at && r.updated_at > SYNC.cursor) SYNC.cursor = r.updated_at; };
  const withQueue = (id, d) => { for (const o of SYNC.q) if (o.d === id && o.p) d = dm(d, o.p); return d; };
  async function initialSync() {
    loadQ();
    let local = {}; try { local = JSON.parse(lsGet('pcledger.docs') || '{}') || {}; } catch (e) { }
    const remote = await rows(''); const first = lsGet('pcledger.syncinit') !== '1';
    const out = {}; remote.forEach(r => { out[r.doc_id] = r.data; bump(r); });
    if (first) {
      for (const id of Object.keys(local)) { if (!isO(local[id])) continue; out[id] = out[id] ? dm(out[id], local[id]) : local[id]; SYNC.q.push({ d: id, p: local[id] }); }
      saveQ(); lsSet('pcledger.syncinit', '1');
    }
    for (const id of Object.keys(out)) out[id] = withQueue(id, out[id]);
    if (Object.keys(out).length) lsSet('pcledger.docs', JSON.stringify(out));
  }
  async function flush() {
    if (!sb || SYNC.flushing || !SYNC.q.length) { if (!SYNC.q.length) setSync('on'); return; }
    SYNC.flushing = true; setSync('busy');
    try {
      while (SYNC.q.length) {
        const o = SYNC.q[0];
        if (o.wipe) { const { error } = await sb.from('ledger_docs').delete().neq('doc_id', ''); if (error) throw error; }
        else { const { data, error } = await sb.rpc('ct_patch', { p_doc: o.d, p_patch: o.p }); if (error) throw error; }
        SYNC.q.shift(); saveQ();
      }
      setSync('on');
    } catch (e) { setSync('off'); clearTimeout(SYNC.t); SYNC.t = setTimeout(flush, 8000); }
    finally { SYNC.flushing = false; }
    if (SYNC.q.length && SYNC.state !== 'off') flush();
  }
  function changed(id, patch) {
    scheduleSheet();
    if (!syncOn || !sb) return;
    SYNC.q.push({ d: id, p: JSON.parse(JSON.stringify(patch)) }); saveQ(); setSync('busy');
    clearTimeout(SYNC.t); SYNC.t = setTimeout(flush, 250);
    scheduleBackup();
  }
  function wiped() {
    if (!syncOn || !sb) return;
    SYNC.q = [{ wipe: 1 }]; saveQ(); clearTimeout(SYNC.t); SYNC.t = setTimeout(flush, 100);
  }
  function uiBusy() { const m = q('#modal'); return !!(m && m.innerHTML); }
  function repaint() {
    if (uiBusy()) { SYNC.deferred = true; return; }
    SYNC.deferred = false; try { render(); } catch (e) { }
  }
  function applyRemote(list) {
    if (SYNC.leaving) return;
    let ch = false;
    for (const r of list) {
      bump(r); if (!isO(r.data)) continue;
      const d = withQueue(r.doc_id, r.data);
      if (JSON.stringify(S.docs[r.doc_id]) === JSON.stringify(d)) continue;
      S.docs[r.doc_id] = d; ch = true;
    }
    if (ch) { try { derive(); } catch (e) { } try { saveLocal(); } catch (e) { } repaint(); }
  }
  async function pull() {
    if (!sb || !booted) return;
    try { applyRemote(await rows(SYNC.cursor ? new Date(new Date(SYNC.cursor).getTime() - 5000).toISOString() : '')); if (SYNC.state === 'off') setSync('on'); if (SYNC.q.length) flush(); else if (SYNC.deferred && !uiBusy()) repaint(); }
    catch (e) { setSync('off'); }
  }
  function startLive() {
    checkDrive();
    loadQ(); setSync(SYNC.q.length ? 'busy' : 'on'); flush();
    try {
      SYNC.ch = sb.channel('ct-' + user.id).on('postgres_changes', { event: '*', schema: 'public', table: 'ledger_docs', filter: 'user_id=eq.' + user.id }, p => {
        if (p.eventType === 'DELETE') {
          const id = p.old && p.old.doc_id; if (id && S.docs[id] && !SYNC.q.length) { delete S.docs[id]; try { derive(); saveLocal(); } catch (e) { } repaint(); }
        } else if (p.new) applyRemote([p.new]);
      }).subscribe();
    } catch (e) { }
    setInterval(pull, 20000);
    window.addEventListener('online', () => { flush(); pull(); });
    window.addEventListener('offline', () => setSync('off'));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
    if (lsGet('pcledger.sheetDirty') === '1') scheduleSheet(8000);
    if (driveOn && autoOn()) { const l = lsGet('pcledger.driveLast'); if (!l || Date.now() - new Date(l) > 12 * 3600e3) scheduleBackup(8000); }
  }
  function syncStatus(dot, txt) {
    if (!syncOn || !sb) return false;
    dot.className = 'dot';
    if (SYNC.state === 'on') { dot.classList.add('ok'); txt.textContent = 'Live sync on'; }
    else if (SYNC.state === 'busy') { dot.classList.add('busy'); txt.textContent = 'Syncing…'; }
    else { dot.classList.add('bad'); txt.textContent = SYNC.q.length ? 'Offline — ' + SYNC.q.length + ' change(s) will sync later' : 'Offline — will sync when back'; }
    return true;
  }

  async function signOut() {
    if (!sb) return;
    if (SYNC.q.length) {
      say('Sending your last changes…');
      clearTimeout(SYNC.t); flush();
      for (let i = 0; i < 20 && SYNC.q.length; i++) await new Promise(r => setTimeout(r, 250));
      if (SYNC.q.length) { say('Not signed out: some changes haven’t reached your account yet. Connect to the internet and try again.'); return; }
    }
    SYNC.leaving = true; clearTimeout(abT); clearTimeout(SYNC.t);
    ['docs', 'syncq', 'syncinit', 'filters', 'driveLast', 'sheetOn', 'sheetId', 'vendorId', 'sheetLast', 'sheetDirty', 'sheetErr'].forEach(k => { try { localStorage.removeItem('pcledger.' + k); } catch (e) { } });
    sb.auth.signOut().finally(() => { location.hash = ''; location.reload(); });
  }

  /* ---------- Settings cards ---------- */
  function cards() {
    let h = '';
    if (authOn && user) {
      const who = user.email || user.phone || '';
      const google = user.app_metadata && user.app_metadata.provider === 'google';
      h += `<div class="card pad" style="margin-bottom:16px"><h2 style="margin-bottom:6px">Account</h2>
        <p class="sub" style="margin-top:0">Signed in as <b>${E(who)}</b>${user.email && user.phone ? ' · ' + E(user.phone) : ''}</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${(user.email || C.ENABLE_EMAIL !== false) && !google ? '<button class="btn" data-act="auEmail">Change email</button>' : ''}
          ${(user.phone || C.ENABLE_PHONE === true) ? '<button class="btn" data-act="auPhone">' + (user.phone ? 'Change phone number' : 'Add phone number') + '</button>' : ''}
          <button class="btn" data-act="auPass">${google ? 'Set a password' : 'Change password'}</button>
          <button class="btn ghost danger" data-act="auOut">Sign out</button></div>
        </div>`;
    }
    if (driveOn) {
      let last = ''; try { last = localStorage.getItem('pcledger.driveLast') || ''; } catch (e) { }
      h += `<div class="card pad" style="margin-bottom:16px"><h2 style="margin-bottom:6px">Google Drive backup</h2>
        <p class="sub" style="margin-top:0">${last ? 'Last backup: <b>' + E(fmtWhen(last)) + '</b>' : 'No backup made yet.'} · Automatic backup: <b>${autoOn() ? 'On' : 'Off'}</b>${server === 'no' ? ' · Tap “Back up now” once to stay connected' : ''}${autoOn() && lsGet('pcledger.driveErr') === '1' ? ' <span style="color:var(--bad,#c0392b)">— needs reconnecting, tap “Back up now”</span>' : ''}</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn pri" data-act="driveBackupNow">Back up now</button><button class="btn" data-act="driveAuto">${autoOn() ? 'Turn off automatic backup' : 'Turn on automatic backup'}</button><button class="btn" data-act="driveRestore">Restore from Drive</button></div>
        </div>`;
      h += sheetCard();
    }
    return h;
  }

  window.Platform = {
    start, cards, syncActive: () => syncOn && !!sb, changed, wiped, syncStatus, pull: () => pull(),
    acts: {
      auOut: signOut,
      auEmail: emailModal, auPhone: phoneModal, auPass: () => passwordModal(false),
      driveBackup: () => driveBackup(false), driveBackupNow: () => driveBackup(false), driveAuto: toggleAuto, driveRestore,
      sheetStart, sheetStop, sheetNow: () => sheetUpdate(false)
    }
  };
})();

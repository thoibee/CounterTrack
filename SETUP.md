# CounterTrack — go-live guide

Do the steps in order. Each one ends with a quick check so you know it worked before moving on.
Budget about 45–60 minutes the first time. Everything below can be done on the free plans except SMS (phone sign-in).

## What you are deploying

| File | What it is |
|---|---|
| `index.html` | The ledger app (same screens as today) plus a few small hooks |
| `platform.js` | Sign-in screen, Account settings, Google Drive backup/restore |
| `config.js` | **The only file you edit.** Your Supabase and Google keys go here |
| `manifest.webmanifest`, `icons/` | Lets you "Add to Home Screen" on phones and "Install" on desktop |
| `vercel.json` / `netlify.toml` | Hosting settings (use whichever host you pick) |

### How it works — please read once
- **Your ledger lives in each browser's storage (localStorage)**, exactly as it does now. Nothing about your entries is sent to a server by the app.
- **Sign-in** (Supabase) decides who gets past the login screen, and keeps each account's data separate on a shared browser. It does **not** encrypt the data on the device.
- **Google Drive backup** is how a ledger moves between devices: *Back up now* on device A, sign in on device B, *Restore from Drive*. It is a manual backup/restore, **not live sync** — two devices edited separately will not merge. Pick one main device for entering data, or back up/restore each time you switch.
- Backups go to your Google account's hidden app folder (`drive.appdata`). The app can only see files it created itself, not the rest of your Drive.
- With the keys left as placeholders, the app behaves exactly as before: no login, no Drive buttons.

---

## Step 1 — Put the app on a public HTTPS URL

Both options give you `https://…` automatically.

**Option A — Netlify (quickest, no account tooling)**
1. Sign up at netlify.com → *Add new site* → *Deploy manually*.
2. Drag the whole `ledger-deploy` folder onto the page. You get a URL like `https://random-name.netlify.app`.
3. *Site configuration → Change site name* to pick something memorable.

**Option B — Vercel (best if you want updates by pushing to GitHub)**
1. Put the folder in a new GitHub repository (it is safe to commit: `config.js` only holds public keys).
2. vercel.com → *Add New → Project* → import the repository.
3. Framework preset: **Other**. Build command: leave empty. Output directory: leave empty (root). Deploy.

**Check:** open the URL on your phone and your computer. The ledger loads (no login yet, because the keys are still placeholders).
Write the URL down — call it `YOUR_URL`. Use it exactly as shown, with no trailing slash and `https`.

> Custom domain (optional): add it in the host's *Domains* settings, then use the new address as `YOUR_URL` everywhere below.

---

## Step 2 — Create the Supabase project (sign-in)

1. supabase.com → *New project*. Choose a region near you (e.g. Mumbai), set a database password (save it; the app never uses it).
2. **Project Settings → API** (or *API Keys*): copy
   - **Project URL** → `SUPABASE_URL`
   - the **anon / publishable** key → `SUPABASE_ANON_KEY`
   Never use the `service_role` / secret key in this app.
3. **Authentication → URL Configuration**
   - *Site URL*: `YOUR_URL`
   - *Redirect URLs*: add `YOUR_URL` and `YOUR_URL/**`
   (While testing locally you can also add `http://localhost:8765`.)
4. **Authentication → Providers → Email**: enabled. Keep *Confirm email* **on** for a real shop (people must prove they own the address). Set the minimum password length to **8** (Authentication → Sign In / Providers settings) to match the app.
5. **Email sending:** Supabase's built-in sender is meant for testing and is heavily rate-limited. Before inviting staff, add your own SMTP under *Authentication → SMTP Settings* (any transactional email service works).
6. Leave *Phone* off for now (see Step 5).

**Check:** nothing to test yet — this is wired up in Step 4.

---

## Step 3 — Google Cloud: one OAuth client for both Google features

You need Google for two things: **Sign in with Google** (configured inside Supabase) and **Drive backup** (configured in `config.js`). One OAuth client can serve both.

1. console.cloud.google.com → create a project (e.g. "CounterTrack").
2. **APIs & Services → Library** → search **Google Drive API** → *Enable*.
3. **APIs & Services → OAuth consent screen** (may appear as *Google Auth Platform*):
   - User type **External**, fill app name, support email, developer email.
   - **Scopes:** add `openid`, `email`, `profile` and `https://www.googleapis.com/auth/drive.appdata`.
   - **Test users:** while the app is in *Testing*, only the Google accounts you list here can sign in. Add yourself and your staff. (To open it to anyone, press *Publish app*. `drive.appdata` is listed by Google as a non-sensitive scope, so publishing should not require Google's verification review — confirm on the consent-screen page when you get there.)
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**
   - Application type: **Web application**
   - **Authorized JavaScript origins:** `YOUR_URL` (and `http://localhost:8765` for local testing)
   - **Authorized redirect URIs:** `https://<your-project-ref>.supabase.co/auth/v1/callback`
     (Supabase shows the exact value on *Authentication → Providers → Google*; copy it from there.)
5. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) and the **Client secret**.
   - Client ID → `GOOGLE_CLIENT_ID` in `config.js`.
   - Client ID **and** secret → Supabase: **Authentication → Providers → Google** → enable → paste both → Save.
   - **The client secret goes only into Supabase. Never put it in `config.js`.**

---

## Step 4 — Fill in `config.js` and redeploy

Edit `config.js`:

```js
SUPABASE_URL: 'https://abcdxyz.supabase.co',
SUPABASE_ANON_KEY: 'eyJ…',
GOOGLE_CLIENT_ID: '1234567890-abc….apps.googleusercontent.com',
ENABLE_EMAIL: true,
ENABLE_PHONE: false,        // turn on only after Step 5
ENABLE_GOOGLE_SIGNIN: true,
DEFAULT_COUNTRY_CODE: '+91',
DRIVE_KEEP_BACKUPS: 30
```

Redeploy (re-drag the folder on Netlify, or `git push` on Vercel). Then test, in a private/incognito window:

1. You see the **Sign in** screen. *Create an account* with email + password → confirm via the email link → sign in.
2. **Continue with Google** signs you in.
3. **Settings → Account:** change password; change email (a confirmation link is sent); *Sign out* returns to the login screen.
4. **Settings → Google Drive backup → Back up now:** a Google popup asks for permission to "view and manage its own configuration data in your Google Drive". After allowing, you see *Backed up to Google Drive*.
5. On a second device (or another browser): sign in, **Restore from Drive**, pick the backup, confirm. Your entries appear.

If the popup is blocked on a phone, allow popups for your site and tap the button again.

---

## Step 5 — Phone number sign-in (optional, paid)

Phone + password needs an SMS provider.
1. Supabase → **Authentication → Providers → Phone** → enable, then connect an SMS provider (Twilio, MessageBird, Vonage, …) and paste its credentials.
2. Sending SMS costs money per message, and in India providers usually require registering your sender ID and message templates (DLT) before messages are delivered — check your provider's current rules before relying on it.
3. Set `ENABLE_PHONE: true` in `config.js` and redeploy. The sign-in screen then shows Email / Phone tabs, and Settings shows *Change phone number* (it texts a code to confirm).

If you don't need it, leave it off: email + Google cover most shops.

---

## Day-to-day use on several devices

- **Home-screen app:** Android Chrome → menu → *Install app*; iPhone Safari → Share → *Add to Home Screen*; desktop Chrome/Edge → install icon in the address bar.
- Make a habit of **Back up now** at the end of each day (it overwrites that day's file and keeps the last 30).
- Switching devices: back up on the old one → *Restore from Drive* on the new one (choose "Replace all current data").
- Also use *Export All Data (JSON)* occasionally and keep the file somewhere safe.

## Things to know

- **Clearing browser data, or "Clear site data", deletes the on-device ledger.** Your Drive backup is the safety net, so keep it current.
- Each account's data is stored separately in the browser, so signing out does not delete it; signing back in shows it again.
- Sign-in is a front door for the app, not data encryption. Anyone with access to the unlocked computer's browser profile could read the stored data, so use a device passcode.
- If the login session expires while you are offline, you must be online once to sign in again.
- Supabase free projects can be paused after a period without activity; sign-in won't work until you resume the project from its dashboard. (Your ledger data is unaffected, as it is not stored there.)
- The `anon` key and Google Client ID in `config.js` are meant to be public. Treat the Supabase `service_role` key and the Google Client **secret** as passwords.

## Troubleshooting

| You see | Usual cause and fix |
|---|---|
| `redirect_uri_mismatch` on Google sign-in | The redirect URI in Google Cloud must be exactly Supabase's `…/auth/v1/callback` URL (Step 3.4). |
| Google shows `origin_mismatch` when backing up | Add `YOUR_URL` to **Authorized JavaScript origins** (exact scheme and host, no trailing slash). |
| "Access blocked: app has not completed verification" / "not allowed" | The consent screen is in *Testing* and your Google account isn't a listed test user (Step 3.3). |
| Confirmation or reset email links open the wrong site | Supabase *Site URL* / *Redirect URLs* must be `YOUR_URL` (Step 2.3). |
| Sign-up emails never arrive | Check spam; the built-in sender is rate-limited — set up custom SMTP (Step 2.5). |
| Login screen says it couldn't load the sign-in service | The device can't reach `cdn.jsdelivr.net`; check the network or any content blocker. |
| Back up now does nothing on a phone | Popup blocked — allow popups for your site and try again. |
| Password change is refused | If *Secure password change* is on in Supabase, sign out and back in, then retry. |

## Not included (possible next steps)

- **Live cloud sync** (every change saved to a database so all devices stay current automatically). This needs the ledger stored in Supabase tables with row-level security — a bigger change; ask if you want it.
- **Offline-first app shell** (a service worker so the app opens with no connection at all).

## Live sync and automatic Drive backup

- **Live sync** uses the `ledger_docs` table in your Supabase project (already created; the SQL is in `supabase-schema.sql` if you ever need to recreate it). Each entry is saved to your account as you enter it and shows up on your other signed-in devices within seconds. Changes made offline are queued and sent when you are back online.
- **Automatic Google Drive backup** needs the Google Client ID (Step 3). Press **Back up now** once in Settings to allow it; after that your ledger is saved to Drive about a minute after each change.

## Staying connected to Google Drive (no repeat pop-ups)

The `drive-token` Edge Function (`supabase/functions/drive-token`) keeps the Drive permission with your account. To switch it on:

1. **Google Cloud Console → APIs & Services → Credentials** → open the Web OAuth client → add a **client secret** (or copy the existing one).
2. **Supabase → Edge Functions → Secrets** → add `GOOGLE_CLIENT_SECRET`. Never put it in `config.js` or this repository.
3. On the Google **OAuth consent screen**, the publishing status should be **In production** (in *Testing* the permission ends after 7 days).
4. In the app: **Settings → Back up now** once (twice if it asks).

Until the secret is added, the app works the old way.

## Keeping the free database awake

`.github/workflows/keep-supabase-awake.yml` pings the database every Monday and Thursday so Supabase's free plan never pauses it for inactivity. Check the Actions tab on GitHub now and then to confirm it is running.

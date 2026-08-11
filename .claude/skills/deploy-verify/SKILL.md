---
name: deploy-verify
description: Use this skill whenever deploying changes to Firebase App Hosting and needing to verify the deployment worked on production — always use this after any commit+push that changes server-side routes, config files (next.config.mjs, apphosting.yaml, package.json build script), public/ assets, or anything needing browser-rendered verification, even if not explicitly asked to "verify". This project auto-deploys on push to main; a green push is NOT proof the new code is live.
---

# deploy-verify — Firebase App Hosting

This project (mekong-fish-dashboard) deploys via **Firebase App Hosting**, not
Vercel. Pushing to `main` auto-triggers a rollout via App Hosting's GitHub
integration. **A successful `git push` is not proof of deploy** — the rollout
builds and swaps in the new code minutes later. Verifying = confirming the new
code actually serves on prod, distinguished from stale cache.

Prod URLs (either works; custom domain preferred):
- Custom domain: `https://mekongfish.info`
- Backend: `https://mekong-fish-dashboard--tracking-fish-app.us-east4.hosted.app`

## The workflow (do these in order)

### 1. Confirm the rollout is actually live — don't trust the push or the timestamp

After `git push origin main`, the rollout takes a few minutes. Two signals:

- **Preliminary (NOT proof):** `firebase apphosting:backends:get mekong-fish-dashboard`
  shows an "Updated Date". **This field does NOT reliably bump on every rollout**
  (verified 2026-07-26: stale timestamp while old code still served). Never
  conclude a deploy succeeded from this alone.
- **Proof:** poll the actually-changed endpoint until the response reflects the
  new code (see §2). Rollout is live when — and only when — that flips.

Poll cadence: every ~20s if you're watching a fast route flip, or ~4 min for a
slow build. A typical rollout in this session landed at ~300–320s after push.
Detect the flip by a signal only the new code produces — a new response field,
a changed count, a new param being honored. Example from this session: polled
`?latest=1` until the `date` key appeared in the JSON (old code ignored the
param and omitted the key).

Note: `firebase apphosting:rollouts:list` is NOT valid in this CLI version
(15.23.0). Use the endpoint-polling method above.

### 2. curl-verify with a clear litmus test

Don't just curl the endpoint and eyeball a 200. Pick a **litmus signal** that
only the new deploy can produce, and diff against the expected change:

- New field appears in JSON (e.g. `date` key added by the fix).
- A count/number shifts to the fixed value (e.g. `/api/water-levels?year=2025`
  went 30 mixed-year records → 365 single-year = confirmed).
- An unrelated-but-proving asset flips (see below).

**Prove infra/serving changes with an asset that isn't your fix.** When the
change is about *serving* (public/ assets, build script, standalone config),
curl a file that proves the mechanism end-to-end even though it's unrelated to
the specific fix. Canonical example: after the `output: 'standalone'` public/
fix, `robots.txt` going 404 → 200 proved ALL of `public/` now serves — a
stronger signal than checking one icon. Keep a stable "canary asset" like
`robots.txt` for any public-serving change.

See [templates/curl-verify.sh](templates/curl-verify.sh) for copy-paste
templates with placeholders.

### 3. Beware cache — separate "new logic" from "cached response"

Several endpoints cache (Firestore-backed caches, 5–15 min TTL; CDN). A 200 with
the right-looking data may be a **stale cached** response, not your new logic.

- **Check a source marker in the response** when one exists: e.g. weather returns
  `source:"cache"` vs `source:"google-weather"` (live). Only the live marker
  proves the runtime path ran.
- **Force a cache miss** with a cache key that was never populated — e.g. call
  `/api/weather/forecast?lat=17.91&lng=101.66&days=4` with coords/days never
  cached, forcing the route to hit the provider with the *current* runtime
  config. This was the verify for the WEATHER_API_KEY rotation: a forced-miss
  returning `source:"google-weather"` + `success:true` proved the new key works.
- Forcing a miss (read-only, novel params) is safer than deleting cache docs.
- The shared fishingRecords cache (fishing-records-cache.js, 15-min TTL) backs
  `/api/fish-prices` and `/api/landing-data`. After a data-shape change, allow
  for up to the TTL, or verify via a param path that recomputes.

### 4. Testing auth-gated endpoints — get a Firebase ID token

Gated routes (e.g. `/api/chat` requireAuth, `/api/research/faithfulness`
staff-only, PDF export role-gated) return 401/403 without a valid token. To test
the authorized path, grab a signed-in user's ID token from a **browser tab
already logged into prod** (DevTools console):

**Method A — compat/global SDK (if `firebase` is on `window`):**
```js
await firebase.auth().currentUser.getIdToken(true)
```

**Method B — modular SDK (this app; token lives in IndexedDB):**
DevTools → Application → IndexedDB → `firebaseLocalStorageDb` →
`firebaseLocalStorage` → the user record → read
`value.stsTokenManager.accessToken`. Or programmatically in the console:
```js
// reads the current user's access token straight from IndexedDB
const req = indexedDB.open('firebaseLocalStorageDb');
req.onsuccess = () => {
  req.result.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage')
    .getAll().onsuccess = e =>
      console.log(e.target.result[0]?.value?.stsTokenManager?.accessToken);
};
```

**Token expires in ~1 hour.** If time has passed since you grabbed it and you
get a 401, the token likely expired — fetch a fresh one, don't assume the deploy
regressed.

Run the full authorization matrix, not just the happy path. This session's
chat-auth-gate verify was 6 curls: no-token→401, member→200, member-on-staff-
route→403, staff→200, plus the two UI paths. Test both "should allow" and
"should deny".

### 5. Browser-render verification when curl JSON isn't enough

For anything a user sees rendered — client-side `useEffect` fetches, label text
composed on the client, interactivity — **curl of the SSR HTML is not enough**;
the data arrives after mount. No Playwright/browser driver is installed in this
project, but **system Google Chrome is present** on macOS. Drive it headless so
client JS runs before you capture the DOM:

```bash
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$CHROME" --headless=new --disable-gpu --no-sandbox \
  --virtual-time-budget=15000 --run-all-compositor-stages-before-draw \
  --dump-dom "https://mekongfish.info/landing" > rendered.html
grep -o "ราคาปลา[^<]*" rendered.html   # assert the client-rendered label
```

`--virtual-time-budget=15000` lets the page's fetches/`useEffect` resolve (bump
it if the route is slow); `--dump-dom` prints the DOM *after* JS runs, unlike
`curl` which only sees SSR output. This is exactly how the fish-price card was
proven to render `ราคาปลา ณ 9 ส.ค. 2569 (อ.เชียงคาน)` with prices, not blank.
Put `rendered.html` in the scratchpad dir, not the repo.

This is a fine one-off approach; only reach for installing Playwright if you need
clicks/multi-step interaction curl+dump-dom can't do.

## Security — never leave credentials in durable places

- **Never paste raw secrets/tokens into chat, commit messages, or shell
  history.** A token pasted in chat is treated as compromised (this happened
  with WEATHER_API_KEY → forced a rotation). ID tokens are short-lived but still
  don't paste them where they persist.
- When setting secrets, use the **interactive** `firebase apphosting:secrets:set`
  prompt (it reads the value without echoing) rather than passing the value as a
  visible CLI argument.
- Never `cat`/`grep`/pipe `.env*` or `*service-account*.json` files. Extract the
  one field you need; don't dump the whole file.
- Order matters when rotating a cached-behind secret: verify the NEW value works
  (forced cache miss, §3) BEFORE deleting the OLD one, or the feature degrades.

## Quick checklist

- [ ] Pushed to `main`; rollout confirmed live by endpoint flip (§1), not the push/timestamp
- [ ] curl litmus test diffs against an expected new-code signal (§2)
- [ ] Cache ruled out — source marker or forced miss (§3)
- [ ] Auth paths tested both allow AND deny, with a fresh ID token (§4)
- [ ] Browser-rendered UI verified via headless Chrome if the change is client-visible (§5)
- [ ] No secrets/tokens left in chat, commits, or shell history

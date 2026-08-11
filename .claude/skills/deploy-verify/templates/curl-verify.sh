#!/usr/bin/env bash
# deploy-verify curl templates for Firebase App Hosting (mekong-fish-dashboard).
# These are TEMPLATES — replace every <PLACEHOLDER> with the real value for the
# change you shipped. Do NOT run as-is. Never paste real tokens into a file that
# gets committed or into shell history; export from a fresh browser grab instead.

PROD="https://mekongfish.info"   # or the backend URL if the domain misbehaves

# ─────────────────────────────────────────────────────────────────────────────
# 1. Poll until the rollout is live — detect a signal ONLY the new code produces.
#    Replace the detection with your fix's litmus (a new key, a changed count…).
# ─────────────────────────────────────────────────────────────────────────────
for i in $(seq 1 40); do
  body=$(curl -s "$PROD/api/<YOUR_ROUTE>?<NEW_PARAM>=1")
  live=$(echo "$body" | python3 -c \
    "import sys,json; d=json.load(sys.stdin); print('<NEW_FIELD>' in d)" 2>/dev/null)
  if [ "$live" = "True" ]; then echo "DEPLOYED after ~$((i*20))s"; break; fi
  echo "attempt $i: not live yet — waiting 20s"; sleep 20
done

# ─────────────────────────────────────────────────────────────────────────────
# 2. Litmus test — diff the response against the EXPECTED new-code result.
#    Print the fields you care about; assert they match the fix.
# ─────────────────────────────────────────────────────────────────────────────
curl -s "$PROD/api/<YOUR_ROUTE>?<NEW_PARAM>=1" | python3 -c "
import sys, json
d = json.load(sys.stdin)
print('success:', d.get('success'))
print('<NEW_FIELD>:', d.get('<NEW_FIELD>'))         # e.g. the resolved date
print('num items:', len(d.get('data', [])))
"

# ─────────────────────────────────────────────────────────────────────────────
# 2b. Public-serving / infra change — prove with a canary asset (unrelated file).
#     robots.txt flipping 404 -> 200 proves ALL of public/ serves again.
# ─────────────────────────────────────────────────────────────────────────────
curl -s -o /dev/null -w "robots.txt -> %{http_code}\n" "$PROD/robots.txt"
curl -s -o /dev/null -w "<YOUR_ASSET> -> %{http_code}\n" "$PROD/<icons/your-asset.svg>"

# ─────────────────────────────────────────────────────────────────────────────
# 3. Cache — separate new logic from a stale cached response.
#    (a) check a source marker if the endpoint has one:
# ─────────────────────────────────────────────────────────────────────────────
curl -s "$PROD/api/<CACHED_ROUTE>" | python3 -c \
  "import sys,json; d=json.load(sys.stdin); print('source:', d.get('source'))"
#     expect source:"<live-marker>" (e.g. "google-weather"), NOT "cache".

#    (b) force a cache MISS with params never populated, to hit the runtime path:
curl -s "$PROD/api/weather/forecast?lat=17.91&lng=101.66&days=4" | python3 -c \
  "import sys,json; d=json.load(sys.stdin); print(d.get('source'), d.get('success'))"

# ─────────────────────────────────────────────────────────────────────────────
# 4. Auth-gated route — run the FULL matrix (allow AND deny).
#    Grab TOKEN fresh from a logged-in prod browser tab (see SKILL.md §4).
#    Token expires in ~1h. Export it in your shell; don't hardcode it here.
# ─────────────────────────────────────────────────────────────────────────────
#   export TOKEN='eyJ...'      # from browser DevTools, this session only
curl -s -o /dev/null -w "no-token -> %{http_code} (expect 401)\n" \
  "$PROD/api/<GATED_ROUTE>"
curl -s -o /dev/null -w "with-token -> %{http_code} (expect 200)\n" \
  -H "Authorization: Bearer $TOKEN" "$PROD/api/<GATED_ROUTE>"
# For a staff-only route: a MEMBER token should get 403, a staff token 200.

# ─────────────────────────────────────────────────────────────────────────────
# 5. Browser-rendered check (client-side useEffect / composed labels).
#    curl sees only SSR HTML; use headless Chrome so JS runs first.
# ─────────────────────────────────────────────────────────────────────────────
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
OUT="<SCRATCHPAD_DIR>/rendered.html"
"$CHROME" --headless=new --disable-gpu --no-sandbox \
  --virtual-time-budget=15000 --run-all-compositor-stages-before-draw \
  --dump-dom "$PROD/<page-path>" > "$OUT"
grep -o "<expected-rendered-text>[^<]*" "$OUT"   # assert the client-rendered UI

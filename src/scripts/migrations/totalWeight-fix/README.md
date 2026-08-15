# Migration: `totalWeight` / `totalValue` record-level fix

Re-derives the record-level `fishingRecords.totalWeight` and `totalValue`
fields using `computeFishListTotals()` — the exact formula the server now
always applies on **PUT/PATCH** edit (commit `210a1cc`). Historical docs
edited through the web form *before* that fix may still carry a
`totalWeight`/`totalValue` that drifted from the `fishList`/`fishData`
actually saved alongside it, because the old edit form's "น้ำหนักปลารวม"
field was a free-text input independent of the per-fish weights, and the
server used to accept it verbatim (`parseFloat` only, no recompute).

**Scope:** record-level `totalWeight`/`totalValue` ONLY. This is a **different
field** from the [`estimatedValue-fix`](../estimatedValue-fix/) migration,
which corrects `fishData[].estimatedValue` (per-fish economic value). This
migration never touches `fishData[].estimatedValue` — run `estimatedValue-fix`
separately if a doc also needs that field corrected.

## Files

| File | Purpose |
|---|---|
| `core.mjs` | Pure diff logic (`computeRecordFix`, `buildUpdatePayload`, `reconcileFishItems`), admin init. No I/O in the pure functions. Uses `computeFishListTotals()` from `src/lib/fish-value.js` — same formula as production. |
| `migrate.mjs` | Dry-run (default) / apply. Backup-before-write, batched, stop-on-fail. |
| `rollback.mjs` | Restore prior state from a backup JSON. |
| `core.test.mjs` | Pure unit tests — run in plain `npm test`. |
| `e2e.emulator.test.mjs` | Full dry-run→apply→rollback against the Firestore emulator. Self-skips if `FIRESTORE_EMULATOR_HOST` unset. |

## Which persisted fields get migrated (verified in code)

`totalWeight`/`totalValue` are persisted on `fishingRecords` docs by:
- `POST /api/fishing-records` (create) — already correct, computed server-side
  from `fishList` (never touched by this migration or by `210a1cc`).
- `PUT  /api/fishing-records/[id]` (edit-save) — **as of `210a1cc`**, always
  recomputed server-side from `fishList` when present. Before that commit,
  accepted whatever the client sent.
- `PATCH /api/fishing-records/[id]` (verify/partial edit) — same as PUT.

So only docs **last edited through PUT/PATCH before `210a1cc` was deployed**
can have a stale `totalWeight`/`totalValue`. Docs only ever created (never
edited) are already correct.

## How the corrected value is computed

`core.mjs`'s `reconcileFishItems(data)` builds a per-item `{weight, price}`
array: prefers `fishList[i]` fields, falls back to the corresponding
`fishData[i]` element for older docs that only carry `fishData` (same
fallback pattern `estimatedValue-fix/core.mjs` uses for price/weight/count).
That array is fed directly into `computeFishListTotals()` from
`src/lib/fish-value.js` — the same function `api/fishing-records/[id]/route.js`
calls in production, so the migration's formula cannot drift from what the
server actually does.

## Blank stored totalWeight/totalValue ("" / null) — filled in, not skipped

Confirmed on production record `mFa9w1sBvs9NQEf64XZQ`: `totalWeight` was
stored as `""` (empty string), not `undefined` and not a parse error, while
`fishList` had real, non-empty data. **This is a distinct case from a truly
absent field.** JS quirk, verified directly (`node -e 'console.log(Number(""))'`
→ `0`): `Number("")` and `Number(null)` both evaluate to `0`, NOT `NaN` — so a
naive `Number(data.totalWeight)` would treat a blank field as "this record
legitimately had totalWeight = 0 already," which is a different claim than
"no measurement was ever recorded here."

`core.mjs` distinguishes three states via `parseStoredTotal()`:
- **absent** (`data.totalWeight === undefined`) — the field key doesn't exist
  at all (e.g. a doc that predates the `totalWeight` field). Never fabricated
  — matches the pre-existing "never invent a field the doc never had" rule.
- **blank** (`""`, `null`, or a whitespace-only string) — the field exists but
  holds nothing meaningful. Unlike "absent", this **is filled in** from the
  recomputed `fishList` total whenever that total is non-zero, since the field
  is clearly meant to hold a number and the stored `fishList` is the only
  available source of truth. If the recomputed total is also `0` (e.g. the
  `fishList` is also empty), nothing is written — no point writing an explicit
  `0` the doc never asked for.
- **present with a real value** — handled exactly as before (numbers, numeric
  strings, or malformed strings all go through the normal diff/edge-flag path).

System-wide scan (2026-08-15): **64 of 1,582** records (4.0%) have
`totalWeight: ""`. Of those, 61 have a real `fishList` total to fill in
(appear in `affected`); the remaining 3 also have empty `fishList`/`fishData`
(nothing to fill, correctly left untouched). No records were found with
`totalWeight: null` or any blank `totalValue` in the current dataset — the
blank state so far is specific to `totalWeight` as an empty string.

## Running it

Credentials resolve exactly like `src/lib/firebase-admin.js`
(`FIREBASE_SERVICE_ACCOUNT` env, or `FIREBASE_ADMIN_CLIENT_EMAIL`+`_PRIVATE_KEY`,
or ADC). For the emulator, set `FIRESTORE_EMULATOR_HOST`.

```bash
# 1) DRY-RUN (default) — writes nothing, prints report + JSON to migration-reports/
node src/scripts/migrations/totalWeight-fix/migrate.mjs
node src/scripts/migrations/totalWeight-fix/migrate.mjs --limit 200   # sample while testing

# 2) APPLY — requires --confirm; backs up to migration-backups/ before writing
node src/scripts/migrations/totalWeight-fix/migrate.mjs --apply --confirm

# 3) ROLLBACK from a backup file
node src/scripts/migrations/totalWeight-fix/rollback.mjs \
  ./migration-backups/totalWeight-fix-<stamp>.json                    # dry-run
node src/scripts/migrations/totalWeight-fix/rollback.mjs \
  ./migration-backups/totalWeight-fix-<stamp>.json --apply --confirm
```

## Emulator e2e

```bash
firebase emulators:start --only firestore
FIRESTORE_EMULATOR_HOST=localhost:8080 NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-mekong \
  node --test src/scripts/migrations/totalWeight-fix/e2e.emulator.test.mjs
```

## Safety properties

- **Dry-run first, always** — apply refuses without `--apply --confirm`.
- **Backup-or-abort** — apply writes+verifies a JSON backup of prior state before
  any Firestore write; a backup failure aborts before touching data.
- **Batched** (≤500 ops/batch), **stop-and-report** on mid-run failure (no
  auto-rollback — operator decides, using the printed backup path).
- **Idempotent** — a second run (migrate or rollback) is a no-op.
- **Never fabricates fields** — a doc that never stored `totalWeight`/`totalValue`
  is left alone; only docs that already have the field get it corrected.

## "ไม่ทราบชนิดปลา" (unidentified catch) — automatically skipped, not a bug

Confirmed (2026-08-15) against production record `PUqRiD3cvfoG6OS4IOlw`
(`source: mobile_app`, `recordedBy.role: researcher`, `totalWeight: "4.5"`,
`fishList`/`fishData` both completely empty): **the mobile app has an
"ไม่ทราบชนิดปลา" option** when logging a catch. A fisher who doesn't know
what species they caught can log only a total weight, with no per-species
breakdown at all — this is an intentional, supported app flow, not data loss
or corruption.

Naively applying this migration to such a record would compute
`computeFishListTotals([])` → `{ totalWeight: 0, totalValue: 0 }` and **zero
out a real, meaningful number the fisher actually reported**. The migration
therefore detects this pattern and **skips `totalWeight` correction for it
entirely** — the record is left completely untouched, not zeroed, not
written at all.

**Why it's safe to skip rather than fix:** if a record like this is later
edited through the web dashboard (e.g. someone identifies the species after
the fact and fills in `fishList`), that edit goes through `PATCH
/api/fishing-records/[id]`, which — as of commit `210a1cc` — *always*
recomputes `totalWeight`/`totalValue` server-side from the `fishList` in that
same request. The normal edit workflow self-corrects these records
automatically the moment real fish-item data is added; this migration
doesn't need to (and must not) touch them preemptively.

**Detection is a heuristic, not a schema field.** There is no
`unidentifiedCatch`/`unknownSpecies`-style boolean anywhere in the Firestore
writes from either app (verified: no such field exists in the codebase this
migration can see). The heuristic used is: `fishList` and `fishData` are both
empty AND the stored `totalWeight` is **positive**. A positive weight with
zero fish items has no other legitimate explanation once this mobile flow is
confirmed to exist. This is necessarily an approximation — if some other,
unrelated bug ever produced the exact same shape (empty items + positive
weight) for a different reason, it would also be skipped by this heuristic
and require a human to notice separately. **Negative** `totalWeight` with
empty items is deliberately *not* covered by this heuristic (see below) — no
business flow, unidentified-catch or otherwise, produces a negative weight.

As of the dry-run on 2026-08-15, exactly **1 of 1,582** scanned records
(`PUqRiD3cvfoG6OS4IOlw`) matches this pattern — the flow exists and is
confirmed real, but is rarely used in the current dataset.

The report distinguishes this from records that still need a human look:
```
── Records skipped intentionally (ไม่ทราบชนิดปลา / unidentified catch): 1 ──
── Edge cases to REVIEW (not auto-fixed): 3 ──
```
Both sections also appear in the JSON report as `skippedUnidentifiedCatchCount`
and `reviewNeededCount`, and every individual flag is still listed under
`edgeFlags` for full transparency.

**Important asymmetry:** the skip applies to `totalWeight` only.
`totalValue` is still checked independently — an unidentified catch has no
per-species price either, so its `totalValue` should already be `0`; if a
record somehow has empty fish items AND a non-zero `totalValue`, that's a
separate, genuine anomaly and is still corrected (see `buildUpdatePayload`
tests in `core.test.mjs`).

## What needs a HUMAN decision (never auto-fixed)

- **`no-fish-items-but-totalWeight-nonzero`**: `fishList` and `fishData` are
  both empty/absent, and the stored `totalWeight` is non-zero but does **not**
  match the unidentified-catch heuristic above (in practice: it's negative).
  Applying the fix would zero this out. Negative weight has no legitimate
  business explanation — **do not blindly apply**; investigate the doc first.
- **`no-fish-items-but-totalValue-nonzero`**: same shape, for `totalValue`.
  Not covered by the unidentified-catch skip (see asymmetry note above) — a
  non-zero value with zero fish items is always suspicious.
- **`unparseable-weight`**: a `fishList`/`fishData` item's `weight` is a
  string that isn't a clean decimal number (e.g. `"0.0.6"`, `"0..6"` — double
  decimal points; or non-numeric like `"abc"`). `computeFishListTotals`
  silently parses these via `parseFloat`, which either yields `NaN` (treated
  as 0) or, for a malformed-but-parseable-prefix string, a technically valid
  but likely wrong number (e.g. `"0.0.6"` → `0`). Flagged so a human can check
  whether the source string needs manual correction before applying. Note:
  well-formed numbers with extra formatting like `"1.20"` or `"0.50"` are
  **not** flagged here — only genuinely malformed strings are.

## Recommended apply window

Run the **dry-run** anytime. Run **apply** in a low-traffic window: writes
touch `totalWeight`/`totalValue`, which the dashboard, fishing/records stats,
fish-species/caught, and landing aggregates all read. Because writes are
batched and idempotent, and edit-save recomputes correctly now (`210a1cc`),
there is no correctness risk to concurrent edits — but a maintenance window
keeps the report/backup a clean point-in-time snapshot.

After applying, the `dashboard`, `fishing/records`, and `landing` totalWeight
figures should converge closer to each other (though `fish-species/caught`'s
figure will remain intentionally lower — see
`finding-stat-mismatch-weight-species-count` — because it filters to
catalog-matched species names only, which this migration does not change).

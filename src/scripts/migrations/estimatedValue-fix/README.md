# Migration: `estimatedValue` price × weight fix

Re-derives `fishingRecords.fishData[].estimatedValue` (and the stored
`totalValue`) using the corrected **price × weight** formula, for historical
docs written before the Level-A patch. Uses the same `fishItemValue()` the app
now uses, so the migration formula cannot drift from production.

**Scope:** the price×weight formula ONLY. Never touches `usage`, never rewrites
`price`, never distinguishes `price=0` from missing price (that is Level B).

## Files

| File | Purpose |
|---|---|
| `core.mjs` | Pure diff logic (`computeRecordFix`, `buildUpdatePayload`), admin init, price-median stats. No I/O in the pure functions. |
| `migrate.mjs` | Dry-run (default) / apply. Backup-before-write, batched, stop-on-fail. |
| `rollback.mjs` | Restore prior state from a backup JSON. |
| `core.test.mjs` | Pure unit tests — run in plain `npm test`. |
| `e2e.emulator.test.mjs` | Full dry-run→apply→rollback against the Firestore emulator. Self-skips if `FIRESTORE_EMULATOR_HOST` unset. |

## Which persisted fields get migrated (verified in code)

`fishData[].estimatedValue` is persisted onto `fishingRecords` docs via **three**
write paths — all now correct going forward, only history is stale:
- `PUT  /api/fishing-records/[id]` (edit-save, writes client `fishData`)
- `PATCH /api/fishing-records/[id]` (verify/partial edit, `fishData` whitelisted)
- `POST /api/admin/sync-fish-data` (`deriveFishData` → `updateDoc`)

`totalValue` is also persisted (client sums `fishData[].estimatedValue`), so this
migration recomputes it from the corrected values — but only when the doc already
stored a `totalValue` (it never fabricates the field).

**`landing-data` is pure compute-on-read** (in-memory `Map`, no Firestore write)
— confirmed no persisted aggregate/cache to migrate there.

## Running it

Credentials resolve exactly like `src/lib/firebase-admin.js`
(`FIREBASE_SERVICE_ACCOUNT` env, or `FIREBASE_ADMIN_CLIENT_EMAIL`+`_PRIVATE_KEY`,
or ADC). For the emulator, set `FIRESTORE_EMULATOR_HOST`.

```bash
# 1) DRY-RUN (default) — writes nothing, prints report + JSON to migration-reports/
node src/scripts/migrations/estimatedValue-fix/migrate.mjs
node src/scripts/migrations/estimatedValue-fix/migrate.mjs --limit 200   # sample while testing

# 2) APPLY — requires --confirm; backs up to migration-backups/ before writing
node src/scripts/migrations/estimatedValue-fix/migrate.mjs --apply --confirm

# 3) ROLLBACK from a backup file
node src/scripts/migrations/estimatedValue-fix/rollback.mjs \
  ./migration-backups/estimatedValue-fix-<stamp>.json                    # dry-run
node src/scripts/migrations/estimatedValue-fix/rollback.mjs \
  ./migration-backups/estimatedValue-fix-<stamp>.json --apply --confirm
```

## Emulator e2e

```bash
firebase emulators:start --only firestore
FIRESTORE_EMULATOR_HOST=localhost:8080 NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-mekong \
  node --test src/scripts/migrations/estimatedValue-fix/e2e.emulator.test.mjs
```

## Safety properties

- **Dry-run first, always** — apply refuses without `--apply --confirm`.
- **Backup-or-abort** — apply writes+verifies a JSON backup of prior state before
  any Firestore write; a backup failure aborts before touching data.
- **Batched** (≤500 ops/batch), **stop-and-report** on mid-run failure (no
  auto-rollback — operator decides, using the printed backup path).
- **Idempotent** — a second run (migrate or rollback) is a no-op.

## What needs a HUMAN decision (never auto-fixed)

- **Edge:** `weight=0/undefined` with `count>0` → corrected value is 0 but fish
  were caught; may under-report. Reported under "Edge cases to REVIEW".
- **Coincidental matches:** old value already equals new (possible prior manual
  fix) — reported, not written.
- **`price` round-trip corruption (task item 7):** the old edit bug
  (`price = estimatedValue / count`) may have written a per-fish `price` into
  `fishList[]`. Flagged when a price is <40% of its species median. **This
  migration reports these but does NOT rewrite `price`** — recovering the
  original per-kg price is a policy decision (you may not be able to recover it
  exactly; options: leave as-is, null it out, or re-source from `fish-prices`).

## Recommended apply window

Run the **dry-run** anytime. Run **apply** in a low-traffic window: writes touch
`fishData`/`totalValue`, which the records dashboard and landing aggregate read.
Because writes are batched and idempotent, and edit-save recomputes correctly
now, there is no correctness risk to concurrent edits — but a maintenance window
keeps the report/backup a clean point-in-time snapshot.
```

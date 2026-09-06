// Per-fish verification status helpers for the /fish-verification workflow.
//
// Verification is tracked PER FISH ITEM inside a fishingRecord's fishList[],
// NOT on the record as a whole (the record-level `verified` field is a separate,
// unrelated concept used elsewhere). Each fish item may carry:
//
//   verificationStatus: 'verified' | 'uncertain' | 'pending'
//   verifiedBy:  { uid, name, email } | null   (reviewer, stamped server-side)
//   verifiedAt:  ISO string | Firestore Timestamp | null
//
// Backward compatibility: legacy fish items have NONE of these fields. They must
// read as 'pending' (ยังไม่เคยตรวจสอบ) and never be counted as verified.

export const VERIFICATION_STATUS = Object.freeze({
  PENDING: 'pending',
  VERIFIED: 'verified',
  UNCERTAIN: 'uncertain',
});

const VALID_STATUSES = new Set(Object.values(VERIFICATION_STATUS));

/**
 * Normalize a fish item's verification status, defaulting legacy/unknown values
 * to 'pending'. Never infers 'verified' from a bare `verified: true` — that is
 * a record-level concept and must not leak into per-fish status.
 */
export function getVerificationStatus(fishItem) {
  const s = fishItem && fishItem.verificationStatus;
  return VALID_STATUSES.has(s) ? s : VERIFICATION_STATUS.PENDING;
}

export const isVerified = (fishItem) =>
  getVerificationStatus(fishItem) === VERIFICATION_STATUS.VERIFIED;
export const isUncertain = (fishItem) =>
  getVerificationStatus(fishItem) === VERIFICATION_STATUS.UNCERTAIN;
export const isPending = (fishItem) =>
  getVerificationStatus(fishItem) === VERIFICATION_STATUS.PENDING;

/**
 * Apply a verification status to a single fish item within a fishList, returning
 * a NEW fishList (immutable). Only the item at `fishIndex` is changed; all other
 * items are left byte-for-byte identical.
 *
 * - status must be one of VERIFICATION_STATUS values.
 * - The fish's identity fields (name/commonName/localName/photo/weight/count …)
 *   are preserved untouched — this NEVER renames or clears the fish.
 * - reviewer/reviewedAt are stamped for verified & uncertain. When resetting to
 *   pending they are cleared so no conflicting/stale reviewer remains.
 *
 * @param {Array} fishList
 * @param {number} fishIndex
 * @param {string} status
 * @param {{ reviewer?: object|null, reviewedAt?: any }} [opts]
 * @returns {Array} new fishList
 */
export function applyVerification(fishList, fishIndex, status, opts = {}) {
  if (!Array.isArray(fishList)) {
    throw new Error('applyVerification: fishList must be an array');
  }
  if (!VALID_STATUSES.has(status)) {
    throw new Error(`applyVerification: invalid status "${status}"`);
  }
  if (fishIndex < 0 || fishIndex >= fishList.length) {
    throw new Error(`applyVerification: fishIndex ${fishIndex} out of range`);
  }

  const { reviewer = null, reviewedAt = null } = opts;

  return fishList.map((fish, i) => {
    if (i !== fishIndex) return fish;

    if (status === VERIFICATION_STATUS.PENDING) {
      // Reset: drop status + reviewer so nothing stale/conflicting is left.
      const { verificationStatus, verifiedBy, verifiedAt, ...rest } = fish;
      return rest;
    }

    return {
      ...fish,
      verificationStatus: status,
      verifiedBy: reviewer,
      verifiedAt: reviewedAt,
    };
  });
}

// Statuses a client is allowed to SET via the verification API. 'pending' is a
// reset that clears metadata; renaming requires 'verified'.
const SETTABLE_STATUSES = new Set([
  VERIFICATION_STATUS.VERIFIED,
  VERIFICATION_STATUS.UNCERTAIN,
  VERIFICATION_STATUS.PENDING,
]);

/**
 * Validate a single-fish verification request body (route-level, → HTTP 400).
 * Does NOT trust verifiedBy/verifiedAt from the client — those are ignored here
 * and stamped server-side. Returns { ok: true } or { ok: false, error }.
 *
 * @param {any} body
 * @param {number} fishListLength  length of the record's fishList (for range check)
 */
export function validateVerificationRequest(body, fishListLength) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid request body' };
  }
  const { fishIndex, verificationStatus, name, localName } = body;

  if (!Number.isInteger(fishIndex)) {
    return { ok: false, error: 'fishIndex must be an integer' };
  }
  if (fishIndex < 0 || fishIndex >= fishListLength) {
    return { ok: false, error: `fishIndex ${fishIndex} out of range (0..${fishListLength - 1})` };
  }
  if (!SETTABLE_STATUSES.has(verificationStatus)) {
    return { ok: false, error: `verificationStatus must be one of: ${[...SETTABLE_STATUSES].join(', ')}` };
  }
  // name/localName are only meaningful when (re)confirming a corrected species.
  if (name !== undefined) {
    if (verificationStatus !== VERIFICATION_STATUS.VERIFIED) {
      return { ok: false, error: 'renaming (name) is only allowed with verificationStatus "verified"' };
    }
    if (typeof name !== 'string' || name.trim() === '') {
      return { ok: false, error: 'name must be a non-empty string' };
    }
  }
  if (localName !== undefined && typeof localName !== 'string') {
    return { ok: false, error: 'localName must be a string' };
  }
  return { ok: true };
}

/**
 * Resolve which fish item a verification request actually targets, using stable
 * identity rather than a bare index (a stale dialog could point fishIndex at a
 * fish that was since reordered/deleted). Policy:
 *
 *  - Items WITH id:
 *      · if fishList[fishIndex].id === fishId → use fishIndex (fast path);
 *      · else if exactly one item has that id → relocate to it (reorder-safe);
 *      · if the id appears 0 or >1 times → 409 (client must reload).
 *  - Legacy items WITHOUT id (no fishId provided):
 *      · require a `fingerprint` (photo+name of the row the client saw) AND that
 *        fishList[fishIndex] still matches it → use fishIndex;
 *      · otherwise 409 — never fall back to index-only when identity can't be
 *        confirmed, so we can't verify the wrong fish.
 *
 * @param {Array} fishList
 * @param {{ fishIndex:number, fishId?:string, fingerprint?:string }} target
 * @returns {{ ok:true, index:number } | { ok:false, error:string, statusCode:number }}
 */
export function resolveFishTarget(fishList, { fishIndex, fishId, fingerprint }) {
  if (!Array.isArray(fishList)) {
    return { ok: false, error: 'Record has no fishList', statusCode: 400 };
  }
  if (!Number.isInteger(fishIndex) || fishIndex < 0 || fishIndex >= fishList.length) {
    return { ok: false, error: `fishIndex ${fishIndex} out of range (0..${fishList.length - 1})`, statusCode: 400 };
  }

  const atIndex = fishList[fishIndex];
  const listHasIds = fishList.some((f) => f && f.id != null && f.id !== '');

  if (fishId != null && fishId !== '') {
    // id-based identity. Count ALL matches first so a duplicate id is rejected
    // even when fishList[fishIndex] happens to be one of them (a stale dialog
    // could otherwise verify the wrong duplicate).
    const matches = [];
    fishList.forEach((f, i) => { if (f && f.id === fishId) matches.push(i); });
    if (matches.length > 1) {
      return { ok: false, statusCode: 409, error: 'fishId is ambiguous (duplicate) — please reload' };
    }
    if (matches.length === 0) {
      return { ok: false, statusCode: 409, error: 'fishId not found — the record changed; please reload' };
    }
    // Exactly one match: use it (fast path when it's at fishIndex, relocate if reordered).
    return { ok: true, index: matches[0] };
  }

  // No fishId supplied.
  if (listHasIds) {
    // The list uses ids but the client didn't send one → stale/incompatible client.
    return { ok: false, statusCode: 409, error: 'fishId required for this record — please reload' };
  }
  // Legacy list without ids: confirm via fingerprint of the row the client saw.
  // Count ALL matches first (no fast path) so a duplicate fingerprint is always
  // rejected, even when fishList[fishIndex] is itself one of the duplicates.
  if (fingerprint != null && fingerprint !== '') {
    const matches = [];
    fishList.forEach((f, i) => { if (fishFingerprint(f) === fingerprint) matches.push(i); });
    if (matches.length > 1) {
      return { ok: false, statusCode: 409, error: 'fish identity is ambiguous (duplicate) — please reload' };
    }
    if (matches.length === 0) {
      return { ok: false, statusCode: 409, error: 'record changed — please reload' };
    }
    return { ok: true, index: matches[0] };
  }
  return { ok: false, statusCode: 409, error: 'cannot confirm fish identity — please reload' };
}

/**
 * Build the replacement fish item for a single-index verification update,
 * preserving every existing field of the fish and only changing verification
 * (and name/localName when renaming+verifying). Reviewer/timestamp come from the
 * server, never the client.
 *
 * @param {object} existingFish        the current fishList[fishIndex]
 * @param {object} params
 * @param {string} params.status       'verified' | 'uncertain' | 'pending'
 * @param {string} [params.name]       new species name (only for verified rename)
 * @param {string} [params.localName]  new local name (only for verified rename)
 * @param {object} params.reviewer     authenticated reviewer { uid, email, role }
 * @param {*}      params.reviewedAt   server timestamp (Firestore Timestamp / ISO)
 * @returns {object} the new fish item
 */
export function buildVerifiedFishItem(existingFish, { status, name, localName, reviewer, reviewedAt }) {
  const base = { ...(existingFish && typeof existingFish === 'object' ? existingFish : {}) };

  // Optional rename (only reached for verified per validateVerificationRequest).
  if (typeof name === 'string' && name.trim() !== '') {
    base.name = name;
    base.commonName = name;
    if (typeof localName === 'string') base.localName = localName;
  }

  if (status === VERIFICATION_STATUS.PENDING) {
    delete base.verificationStatus;
    delete base.verifiedBy;
    delete base.verifiedAt;
    return base;
  }

  base.verificationStatus = status;
  base.verifiedBy = reviewer;
  base.verifiedAt = reviewedAt;
  return base;
}

/**
 * Compute the Firestore update for a single-fish verification change, given the
 * CURRENT record data (as read inside a transaction) and the request body. Pure
 * and fully testable — the route wraps it in a transaction and supplies IO.
 *
 * Guarantees:
 *  - validates fishIndex/status/name against the actual current fishList length
 *    → { ok:false, statusCode:400 } on bad input, 400 when no fishList exists;
 *  - mutates ONLY fishList[fishIndex]; every other fish (and its verifiedBy/
 *    verifiedAt history) is preserved unchanged;
 *  - reviewer + reviewedAt are taken from the server, never the client;
 *  - on a verified rename, keeps the parallel fishData[fishIndex] in sync and
 *    recomputes totals via the injected computeTotals fn.
 *
 * @param {object} recordData        current fishing record data
 * @param {object} body              { fishIndex, verificationStatus, name?, localName? }
 * @param {object} ctx
 * @param {object} ctx.reviewer      { uid, email, role } from auth
 * @param {*}      ctx.reviewedAt    server timestamp
 * @param {*}      [ctx.now]         value for updatedAt (defaults to reviewedAt)
 * @param {function} [ctx.computeTotals]  (fishList) => { totalWeight, totalValue }
 * @returns {{ ok:true, updateData:object } | { ok:false, error:string, statusCode:number }}
 */
export function computeVerificationUpdate(recordData, body, ctx) {
  const { reviewer, reviewedAt, now = reviewedAt, computeTotals } = ctx || {};
  const fishList = recordData && Array.isArray(recordData.fishList) ? recordData.fishList : null;
  if (!fishList) {
    return { ok: false, error: 'Record has no fishList', statusCode: 400 };
  }

  const { fishIndex, fishId, fingerprint, verificationStatus, name, localName } = body || {};

  // Validate status/name/range first (→ 400 for malformed requests).
  const check = validateVerificationRequest({ fishIndex, verificationStatus, name, localName }, fishList.length);
  if (!check.ok) {
    return { ok: false, error: check.error, statusCode: 400 };
  }

  // Resolve the TRUE target by stable identity (id / fingerprint), not the raw
  // index — a stale dialog could otherwise verify the wrong fish. → 409 on any
  // identity mismatch so the client reloads.
  const target = resolveFishTarget(fishList, { fishIndex, fishId, fingerprint });
  if (!target.ok) {
    return { ok: false, error: target.error, statusCode: target.statusCode };
  }
  const idx = target.index;

  const newFishList = fishList.slice();
  newFishList[idx] = buildVerifiedFishItem(fishList[idx], {
    status: verificationStatus,
    name,
    localName,
    reviewer,
    reviewedAt,
  });

  const updateData = { fishList: newFishList, updatedAt: now };

  const isRename = typeof name === 'string' && name.trim() !== '';
  if (isRename) {
    if (Array.isArray(recordData.fishData) && recordData.fishData[idx]) {
      const newFishData = recordData.fishData.slice();
      newFishData[idx] = {
        ...newFishData[idx],
        species: name,
        ...(typeof localName === 'string' ? { localName } : {}),
      };
      updateData.fishData = newFishData;
    }
    if (typeof computeTotals === 'function') {
      const { totalWeight, totalValue } = computeTotals(newFishList);
      updateData.totalWeight = totalWeight;
      updateData.totalValue = totalValue;
    }
  }

  return { ok: true, updateData, index: idx };
}

// The three fields that make up per-fish verification metadata. Only the
// dedicated verification route may write these; every generic writer must
// preserve the values already in Firestore and ignore client-supplied ones.
export const VERIFICATION_META_KEYS = ['verificationStatus', 'verifiedBy', 'verifiedAt'];

/** Return a copy of a fish item with all verification metadata removed. */
export function stripVerificationFields(fish) {
  if (!fish || typeof fish !== 'object') return fish;
  const { verificationStatus, verifiedBy, verifiedAt, ...rest } = fish;
  return rest;
}

/**
 * Stable fingerprint for a fish item that has NO id, used only as a fallback to
 * match a legacy item to its previous self. Deliberately NOT based on name alone
 * (names are editable and can repeat); combines the immutable-ish photo URL with
 * the original name so a rename or a same-named sibling won't collide silently.
 */
export function fishFingerprint(fish) {
  if (!fish || typeof fish !== 'object') return null;
  const photo = typeof fish.photo === 'string' ? fish.photo : '';
  const name = typeof fish.name === 'string' ? fish.name : (fish.commonName || '');
  if (!photo && !name) return null;
  return `fp:${photo}::${name}`;
}

/**
 * Merge verification metadata from the CURRENT Firestore fishList back into an
 * incoming (client-sent) fishList, and drop any client-supplied verification
 * fields. Used by every generic writer (PATCH/PUT) so that editing weight/price/
 * weather/etc. never clears or moves the reviewer history — and never lets the
 * client set verification through the generic path.
 *
 * Matching strategy (in order, each existing item used at most once):
 *  1. by `id` — the stable per-fish id (primary; safe across rename/reorder);
 *  2. by fingerprint (photo+name) for legacy items with no id — only when the
 *     fingerprint is UNIQUE on both sides, so it can't move metadata to the
 *     wrong fish;
 *  3. positional (same index) ONLY as a last resort AND only when the two lists
 *     have equal length and NEITHER side uses ids — mirrors "structure + count
 *     still match". If lengths differ, no positional fallback (avoid leakage).
 *
 * An incoming item that matches nothing starts fresh as pending (no metadata).
 * A deleted existing item simply isn't carried over. Metadata is never assigned
 * to more than one incoming item.
 *
 * @param {Array} existingFishList  latest fishList from Firestore
 * @param {Array} incomingFishList  fishList sent by the client
 * @returns {Array} incoming list with verification metadata restored from existing
 */
export function mergeExistingVerificationMetadata(existingFishList, incomingFishList) {
  if (!Array.isArray(incomingFishList)) return incomingFishList;
  const existing = Array.isArray(existingFishList) ? existingFishList : [];

  // Index existing items by id and by fingerprint (track duplicates).
  const byId = new Map();
  const fpCount = new Map();
  const fpItem = new Map();
  const anyExistingHasId = existing.some((f) => f && f.id != null && f.id !== '');
  const anyIncomingHasId = incomingFishList.some((f) => f && f.id != null && f.id !== '');

  for (const f of existing) {
    if (!f || typeof f !== 'object') continue;
    if (f.id != null && f.id !== '') {
      byId.set(f.id, f);
    } else {
      const fp = fishFingerprint(f);
      if (fp) {
        fpCount.set(fp, (fpCount.get(fp) || 0) + 1);
        fpItem.set(fp, f);
      }
    }
  }

  const usedIds = new Set();
  const usedFps = new Set();
  const canPositional =
    !anyExistingHasId && !anyIncomingHasId && existing.length === incomingFishList.length;

  const pickMetadata = (source) => {
    const meta = {};
    for (const k of VERIFICATION_META_KEYS) {
      if (source && source[k] !== undefined) meta[k] = source[k];
    }
    return meta;
  };

  return incomingFishList.map((incoming, index) => {
    if (!incoming || typeof incoming !== 'object') return incoming;
    // Always drop client-supplied verification fields first.
    const base = stripVerificationFields(incoming);

    let match = null;
    // 1) by id
    if (incoming.id != null && incoming.id !== '' && byId.has(incoming.id) && !usedIds.has(incoming.id)) {
      match = byId.get(incoming.id);
      usedIds.add(incoming.id);
    }
    // 2) by unique fingerprint (legacy, no id on this item)
    if (!match && (incoming.id == null || incoming.id === '')) {
      const fp = fishFingerprint(incoming);
      if (fp && fpCount.get(fp) === 1 && !usedFps.has(fp)) {
        match = fpItem.get(fp);
        usedFps.add(fp);
      }
    }
    // 3) positional last resort (no ids anywhere + equal length)
    if (!match && canPositional) {
      match = existing[index];
    }

    if (!match) return base; // new / unmatched → pending, no metadata
    return { ...base, ...pickMetadata(match) };
  });
}

/**
 * Strict merge for generic writers (PUT/PATCH). Returns a 409 conflict rather
 * than risk losing or moving verification metadata. Rules:
 *  - Client verification fields are always stripped from the incoming list.
 *  - Duplicate `id` on EITHER the stored or incoming list → 409.
 *  - For EVERY stored fish that is verified/uncertain, there must be exactly one
 *    incoming item that is unambiguously the SAME fish:
 *      · stored has an id → the incoming item must carry that same id;
 *        (if the stored fish has an id but no incoming item does, that's unsafe
 *         → 409, because we can't prove which incoming item is that fish);
 *      · stored is legacy (no id) → its fingerprint must be non-empty and unique
 *        on BOTH sides.
 *    Otherwise → 409. Metadata is never silently dropped, moved, or matched
 *    positionally for a reviewed fish.
 *  - New/unmatched incoming items stay pending (no metadata).
 *  - Deletion of a reviewed fish is NOT inferred from "unmatched" — an unmatched
 *    reviewed fish is a 409. To delete a reviewed fish, pass its id/fingerprint
 *    in opts.deletions (explicit); such a fish is then allowed to be absent.
 *
 * @param {Array} existingFishList
 * @param {Array} incomingFishList
 * @param {{ deletions?: Array<{id?:string, fingerprint?:string}> }} [opts]
 * @returns {{ ok:true, fishList:Array } | { ok:false, statusCode:409, error:string }}
 */
export function mergeExistingVerificationMetadataStrict(existingFishList, incomingFishList, opts = {}) {
  if (!Array.isArray(incomingFishList)) {
    return { ok: true, fishList: incomingFishList };
  }
  const existing = Array.isArray(existingFishList) ? existingFishList : [];
  const deletions = Array.isArray(opts.deletions) ? opts.deletions : [];
  const isDeleted = (f) => deletions.some((d) =>
    (d.id != null && d.id !== '' && d.id === f.id) ||
    (d.fingerprint != null && d.fingerprint !== '' && d.fingerprint === fishFingerprint(f))
  );

  // Duplicate id detection on both sides.
  const countIds = (list) => {
    const c = new Map();
    for (const f of list) {
      if (f && f.id != null && f.id !== '') c.set(f.id, (c.get(f.id) || 0) + 1);
    }
    return c;
  };
  for (const [, n] of countIds(existing)) {
    if (n > 1) return { ok: false, statusCode: 409, error: 'duplicate fish id in stored record — please reload' };
  }
  for (const [, n] of countIds(incomingFishList)) {
    if (n > 1) return { ok: false, statusCode: 409, error: 'duplicate fish id in submitted record — please reload' };
  }

  const hadMeta = (f) => f && (f.verificationStatus === VERIFICATION_STATUS.VERIFIED || f.verificationStatus === VERIFICATION_STATUS.UNCERTAIN);

  // Every reviewed stored fish must be unambiguously present in the incoming
  // list (unless explicitly deleted). Otherwise refuse — never drop/move.
  for (const f of existing) {
    if (!hadMeta(f) || isDeleted(f)) continue;

    if (f.id != null && f.id !== '') {
      const matches = incomingFishList.filter((e) => e && e.id === f.id).length;
      if (matches !== 1) {
        return {
          ok: false,
          statusCode: 409,
          error: 'cannot preserve verification: reviewed fish not uniquely present in submitted list — please reload',
        };
      }
    } else {
      // legacy reviewed fish: fingerprint must be non-empty and unique both sides
      const fp = fishFingerprint(f);
      if (!fp) {
        return { ok: false, statusCode: 409, error: 'cannot preserve verification for legacy fish (no fingerprint) — please reload' };
      }
      const existingSameFp = existing.filter((e) => fishFingerprint(e) === fp).length;
      const incomingSameFp = incomingFishList.filter((e) => fishFingerprint(e) === fp).length;
      if (existingSameFp !== 1 || incomingSameFp !== 1) {
        return { ok: false, statusCode: 409, error: 'cannot preserve verification for legacy fish (ambiguous) — please reload' };
      }
    }
  }

  const merged = mergeExistingVerificationMetadata(existing, incomingFishList);
  return { ok: true, fishList: merged };
}

/**
 * Reconcile the dialog rows of a single record against the authoritative
 * fishList the server returned. The server may have RELOCATED the target by id/
 * fingerprint (e.g. list reordered), so a row's cached fishIndex can be stale —
 * we must re-derive each row's identity match rather than trust fishIndex.
 *
 * Policy (mirrors resolveFishTarget exactly):
 *  - Row WITH fishId → must match exactly ONE item by id. Update its fishIndex,
 *    name, localName, status, reviewer, time from that item. Its fishId is
 *    preserved (never reassigned to the id sitting at the old index).
 *  - Row WITHOUT fishId (legacy) → match by fingerprint; must be UNIQUE.
 *  - Any row that matches zero or >1 items → identity_conflict (caller reloads).
 *
 * Pure: returns { ok:true, rows } or { ok:false, reason:'identity_conflict' }.
 * Only rows belonging to `recordId` are reconciled; others pass through.
 *
 * @param {Array} rows              recordsDialog.records
 * @param {string} recordId        which record the server fishList belongs to
 * @param {Array} serverFishList   authoritative fishList from the server
 * @returns {{ ok:true, rows:Array } | { ok:false, reason:string }}
 */
export function reconcileVerificationRows(rows, recordId, serverFishList) {
  if (!Array.isArray(rows)) return { ok: false, reason: 'identity_conflict' };
  if (!Array.isArray(serverFishList)) return { ok: false, reason: 'identity_conflict' };

  const outRows = [];
  for (const row of rows) {
    if (!row || row.recordId !== recordId) { outRows.push(row); continue; }

    let matchIdx = -1;
    if (row.fishId != null && row.fishId !== '') {
      const idxs = [];
      serverFishList.forEach((f, i) => { if (f && f.id === row.fishId) idxs.push(i); });
      if (idxs.length !== 1) return { ok: false, reason: 'identity_conflict' };
      matchIdx = idxs[0];
    } else {
      const fp = fishFingerprint({ photo: row.photo, name: row.currentName });
      if (!fp) return { ok: false, reason: 'identity_conflict' };
      const idxs = [];
      serverFishList.forEach((f, i) => { if (fishFingerprint(f) === fp) idxs.push(i); });
      if (idxs.length !== 1) return { ok: false, reason: 'identity_conflict' };
      matchIdx = idxs[0];
    }

    const fish = serverFishList[matchIdx];
    outRows.push({
      ...row,
      fishIndex: matchIdx, // latest position
      // fishId stays the row's own id (or adopt the matched legacy item's id if any)
      fishId: row.fishId != null && row.fishId !== '' ? row.fishId : (fish.id ?? null),
      currentName: fish.name || fish.commonName || row.currentName,
      localName: fish.localName || '',
      verificationStatus: fish.verificationStatus || null,
      verifiedBy: fish.verifiedBy || null,
      verifiedAt: fish.verifiedAt || null,
      fullFishList: serverFishList,
    });
  }
  return { ok: true, rows: outRows };
}

/**
 * Pure decision for the client: given a DEFINITE dialog snapshot (read from a
 * ref, NOT from inside a setState updater), decide what to do with a server
 * fishList response. Returns one of:
 *   { action: 'stale' }                     dialog closed or switched fish → ignore
 *   { action: 'reload' }                    identity conflict → reload dialog
 *   { action: 'apply', rows }               reconciled rows to commit
 *
 * Keeping this pure lets us prove the success/conflict/stale decision without a
 * React updater, so success can never be reported from a value still pending in
 * a setState callback.
 *
 * @param {{ open:boolean, fishName:string, records:Array }} snapshot
 * @param {string} recordId
 * @param {Array} serverFishList
 * @param {string|null} expectedFishName  fishName the request was issued under
 */
export function resolveReconcileDecision(snapshot, recordId, serverFishList, expectedFishName) {
  if (!snapshot || !snapshot.open) return { action: 'stale' };
  if (expectedFishName != null && snapshot.fishName !== expectedFishName) return { action: 'stale' };
  if (!Array.isArray(serverFishList)) return { action: 'reload' };
  const result = reconcileVerificationRows(snapshot.records, recordId, serverFishList);
  if (!result.ok) return { action: 'reload' };
  return { action: 'apply', rows: result.rows };
}

/**
 * Pure guard for a dialog-load response (openRecordsDialog / reloadRecordsDialog).
 * A dialog load races: the user can open fish A, then fish B, and A's response
 * can arrive last. This decides whether a given response may still write to the
 * dialog. It must NOT depend on setState being synchronous — callers pass a
 * DEFINITE snapshot (from a ref) and the request's own context.
 *
 * Returns true ONLY when ALL hold:
 *  - the request is still the latest issued (reqSeq === latestSeq);
 *  - it wasn't aborted;
 *  - the dialog is still open;
 *  - the dialog is still showing the fish this request was issued for
 *    (snapshot.fishName === reqFishName).
 *
 * @param {object} p
 * @param {number} p.reqSeq          sequence assigned when the request started
 * @param {number} p.latestSeq       latest sequence issued for dialog loads
 * @param {boolean} p.aborted        whether this request's AbortController fired
 * @param {string} p.reqFishName     fishName the request was issued for
 * @param {{ open:boolean, fishName:string }} p.snapshot  current dialog snapshot
 * @returns {boolean}
 */
export function shouldApplyDialogResponse({ reqSeq, latestSeq, aborted, reqFishName, snapshot }) {
  if (aborted) return false;
  if (reqSeq !== latestSeq) return false;
  if (!snapshot || !snapshot.open) return false;
  if (snapshot.fishName !== reqFishName) return false;
  return true;
}

/**
 * Count per-fish verification statuses across a set of record rows. Each row is
 * expected to expose a fish item (or its verificationStatus). Legacy items with
 * no status count as pending — never as verified.
 *
 * Accepts rows shaped either as the fish item itself or as { verificationStatus }.
 */
export function countStatuses(rows) {
  const counts = { verified: 0, uncertain: 0, pending: 0, total: 0 };
  if (!Array.isArray(rows)) return counts;
  for (const row of rows) {
    const status = getVerificationStatus(row);
    counts[status] += 1;
    counts.total += 1;
  }
  return counts;
}

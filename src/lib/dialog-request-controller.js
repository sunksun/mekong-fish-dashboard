// Framework-free controller for the Records Dialog's async loads. Extracted from
// the page so the race/ref behavior can be unit-tested with the SAME code the UI
// runs (not a re-implementation).
//
// It owns:
//  - a monotonic request seq + the in-flight AbortController;
//  - the "should this response still apply?" guard (seq + abort + dialog snapshot).
//
// State is external: the caller injects `getSnapshot()` (a DEFINITE current
// snapshot, e.g. from a ref kept in lockstep with React state) and `commit(next)`
// (writes state + ref together). The controller never assumes setState is
// synchronous — every decision reads getSnapshot().

import { shouldApplyDialogResponse } from './fish-verification.js';

/**
 * Lockstep dialog state: keeps a ref-like `current` and a React setter in sync at
 * the SAME synchronous point. The page uses this so recordsDialogRef.current is
 * never behind React state (the old useEffect sync lagged and could make a guard
 * reject a valid fast response).
 *
 * update(nextOrUpdater):
 *   - computes `next` from the DEFINITE current value (for functional updates),
 *   - assigns current = next,
 *   - calls setState(next) with a PLAIN value (never a function), so React Strict
 *     Mode's double-invoke of updaters can't diverge ref from state or run a side
 *     effect twice (there are no side effects inside a React updater here).
 *
 * @param {any} initial
 * @param {(next:any) => void} setState  React state setter
 */
export function createLockstepDialogState(initial, setState) {
  const box = { current: initial };
  const update = (nextOrUpdater) => {
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(box.current) : nextOrUpdater;
    box.current = next;
    setState(next);
    return next;
  };
  return {
    get: () => box.current,
    update,
  };
}

/**
 * @param {object} deps
 * @param {() => {open:boolean, fishName:string}} deps.getSnapshot  current dialog snapshot (definite)
 * @param {(next:object|Function) => void} deps.commit              lockstep state+ref writer
 * @param {(fishName:string, signal:AbortSignal) => Promise<{success:boolean, records?:Array}>} deps.fetchRecords
 * @param {() => Promise<void>} [deps.loadSpecies]                  optional pre-step (idempotent)
 * @param {(msg:string, err:any) => void} [deps.onError]           optional error sink (e.g. console.error)
 * @param {() => AbortController} [deps.makeController]             injectable for tests
 */
export function createDialogRequestController(deps) {
  const {
    getSnapshot, commit, fetchRecords, loadSpecies,
    onError = () => {},
    makeController = () => new AbortController(),
  } = deps;

  const ref = { seq: 0, controller: null };

  const guardFor = (seq, controller, fishName) => () =>
    shouldApplyDialogResponse({
      reqSeq: seq,
      latestSeq: ref.seq,
      aborted: controller.signal.aborted,
      reqFishName: fishName,
      snapshot: getSnapshot(),
    });

  async function load({ fishName, fishLocalName }) {
    if (ref.controller) ref.controller.abort();
    const seq = ++ref.seq;
    const controller = makeController();
    ref.controller = controller;

    // Newest request owns the dialog: set it synchronously.
    commit({ open: true, fishName, fishLocalName: fishLocalName || '', records: [], loading: true });

    if (loadSpecies) await loadSpecies();

    const guard = guardFor(seq, controller, fishName);

    try {
      const result = await fetchRecords(fishName, controller.signal);
      if (!guard()) return; // superseded / closed / switched → ignore
      commit(prev =>
        result && result.success
          ? { ...prev, records: result.records, loading: false }
          : { ...prev, loading: false }
      );
    } catch (err) {
      if (controller.signal.aborted) return; // aborted → silent
      onError('Error loading records:', err);
      if (!guard()) return; // a newer request owns the dialog now
      commit(prev => ({ ...prev, loading: false }));
    } finally {
      if (ref.controller === controller) ref.controller = null;
    }
  }

  // Abort in-flight load + invalidate seq so a late response is rejected. The
  // caller is responsible for committing the closed dialog state (so it can also
  // clear editing state etc.), but we bump seq here.
  function invalidate() {
    if (ref.controller) ref.controller.abort();
    ref.seq += 1;
    ref.controller = null;
  }

  return { load, invalidate, _ref: ref };
}

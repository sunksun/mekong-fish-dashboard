// Pure authorization policy — no Next/Firebase imports, so it can be unit-tested
// directly under `node --test`. api-auth.js re-exports canManageFishVerification
// and uses it in requireAdminOrResearcher, so this IS the production decision
// (not a duplicated role table).

import { USER_ROLES } from '../types/index.js';

/**
 * Who may manage per-fish verification (the /fish-verification workflow and its
 * dedicated write route). Only ADMIN and RESEARCHER.
 * @param {string|null|undefined} role
 * @returns {boolean}
 */
export function canManageFishVerification(role) {
  return role === USER_ROLES.ADMIN || role === USER_ROLES.RESEARCHER;
}

/**
 * Framework-free production guard flow. Firebase/Next adapters are injected,
 * while token failure, role lookup, and the authorization decision live here.
 * api-auth.js delegates requireAdminOrResearcher to this function verbatim.
 */
export async function requireAdminOrResearcherWithIO(
  request,
  { verifyToken, getUserRole, deny }
) {
  const tokenResult = await verifyToken(request);
  if (tokenResult.error) {
    return deny(tokenResult.status || 401, tokenResult.error);
  }

  const role = await getUserRole(tokenResult.uid, tokenResult.email);
  if (!canManageFishVerification(role)) {
    return deny(403, 'Insufficient permissions');
  }

  return {
    uid: tokenResult.uid,
    email: tokenResult.email,
    role,
  };
}

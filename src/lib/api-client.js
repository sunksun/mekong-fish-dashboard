import { auth } from './firebase';

/**
 * Fetch wrapper ที่แนบ Firebase ID token ไปกับ request โดยอัตโนมัติ
 * ใช้กับ API routes ที่ต้อง auth
 */
export async function authFetch(url, options = {}) {
  // Restore persisted sign-in before reading currentUser on a page reload.
  await auth.authStateReady();
  options.signal?.throwIfAborted();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('กรุณาเข้าสู่ระบบก่อนโหลดข้อมูล');
  }
  const headers = new Headers(options.headers || {});
  // Do not send an unauthenticated request when token retrieval fails.
  const token = await user.getIdToken();
  options.signal?.throwIfAborted();
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type') && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(url, { ...options, headers });
}

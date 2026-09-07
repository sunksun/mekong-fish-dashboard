import { createHash, randomUUID } from 'node:crypto';

export const VISITOR_COOKIE_NAME = 'mekong_visitor_id';
export const VISITOR_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidVisitorId(value) {
  return typeof value === 'string' && UUID_V4_RE.test(value);
}

export function resolveVisitorId(value) {
  return isValidVisitorId(value) ? value : randomUUID();
}

export function hashVisitorId(value) {
  if (!isValidVisitorId(value)) throw new TypeError('Invalid visitor ID');
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function visitorCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: VISITOR_COOKIE_MAX_AGE,
  };
}

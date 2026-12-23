'use strict';

/**
 * Authentication helpers.
 *
 * Browser authentication uses an opaque, server-side session. Only a
 * SHA-256 hash of the session token is stored in the database. The raw token is
 * sent to the browser in an HttpOnly cookie, so frontend JavaScript cannot
 * read or persist it. A separate CSRF token is stored hashed with the
 * session and mirrored in a non-HttpOnly cookie for the double-submit check.
 */

const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');

const SESSION_COOKIE = 'padhlo_session';
const CSRF_COOKIE = 'padhlo_csrf';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

async function checkPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function tokensMatch(rawToken, storedHash) {
  if (!rawToken || !storedHash) return false;
  const actual = Buffer.from(hashToken(rawToken));
  const expected = Buffer.from(String(storedHash));
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function parseCookies(req) {
  const header = req.get ? (req.get('Cookie') || '') : (req.headers?.cookie || '');
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try { cookies[name] = decodeURIComponent(value); } catch { cookies[name] = value; }
  }
  return cookies;
}

function cookieOptions({ httpOnly = true, maxAgeMs = SESSION_TTL_MS } = {}) {
  return {
    httpOnly,
    secure: process.env.NODE_ENV === 'production' || process.env.PADHLO_COOKIE_SECURE === '1',
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
}

function setSessionCookies(res, sessionToken, csrfToken) {
  res.cookie(SESSION_COOKIE, sessionToken, cookieOptions({ httpOnly: true }));
  res.cookie(CSRF_COOKIE, csrfToken, cookieOptions({ httpOnly: false }));
}

function clearSessionCookies(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions({ httpOnly: true, maxAgeMs: 0 }));
  res.clearCookie(CSRF_COOKIE, cookieOptions({ httpOnly: false, maxAgeMs: 0 }));
}

async function createSession(userId) {
  const sessionToken = randomToken(32);
  const csrfToken = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await db.createSession({
    userId,
    tokenHash: hashToken(sessionToken),
    csrfTokenHash: hashToken(csrfToken),
    expiresAt,
  });
  return { sessionToken, csrfToken, expiresAt };
}

async function getRequestSession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const session = await db.findSessionByTokenHash(hashToken(token));
  if (!session || session.revokedAt) return null;
  if (Date.parse(session.expiresAt) <= Date.now()) {
    await db.revokeSessionByTokenHash(session.tokenHash);
    return null;
  }
  return session;
}

async function revokeRequestSession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) await db.revokeSessionByTokenHash(hashToken(token));
}

/** Require a valid HttpOnly-cookie session and attach the current user. */
async function requireAuth(req, res, next) {
  let session;
  try {
    session = await getRequestSession(req);
  } catch (error) {
    return next(error);
  }
  if (!session) {
    return res.status(401).json({ error: 'Login required', requestId: req.requestId });
  }
  let user;
  try {
    user = await db.findUserById(session.userId);
  } catch (error) {
    return next(error);
  }
  if (!user) {
    await db.revokeSessionByTokenHash(session.tokenHash);
    return res.status(401).json({ error: 'Login required', requestId: req.requestId });
  }
  req.session = session;
  req.user = user;
  return next();
}

/**
 * Attach the user when a valid session exists; otherwise continue as guest.
 * Used by public feedback so signed-in reports can be included in export.
 */
async function optionalAuth(req, res, next) {
  try {
    const session = await getRequestSession(req);
    if (session) {
      const user = await db.findUserById(session.userId);
      if (user) {
        req.session = session;
        req.user = user;
      }
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

/**
 * CSRF defence for cookie-authenticated state changes. SameSite=Lax is one
 * layer; this double-submit token check is the second. The frontend reads
 * the non-HttpOnly CSRF cookie and sends it as X-CSRF-Token.
 */
function requireCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const supplied = req.get('X-CSRF-Token') || '';
  if (!req.session || !tokensMatch(supplied, req.session.csrfTokenHash)) {
    return res.status(403).json({ error: 'Invalid CSRF token', requestId: req.requestId });
  }
  return next();
}

/**
 * Reject clearly cross-site browser writes, including login CSRF attempts.
 * Requests without browser origin metadata (tests, curl, same-origin form
 * posts from older browsers) continue to the normal auth/CSRF checks.
 */
function rejectCrossSiteWrites(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const fetchSite = req.get('Sec-Fetch-Site');
  if (fetchSite === 'cross-site') {
    return res.status(403).json({ error: 'Cross-site request rejected', requestId: req.requestId });
  }
  const origin = req.get('Origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== req.get('Host')) {
        return res.status(403).json({ error: 'Cross-site request rejected', requestId: req.requestId });
      }
    } catch {
      return res.status(403).json({ error: 'Cross-site request rejected', requestId: req.requestId });
    }
  }
  return next();
}

module.exports = {
  SESSION_COOKIE,
  CSRF_COOKIE,
  SESSION_TTL_MS,
  hashPassword,
  checkPassword,
  randomToken,
  hashToken,
  tokensMatch,
  parseCookies,
  setSessionCookies,
  clearSessionCookies,
  createSession,
  getRequestSession,
  revokeRequestSession,
  requireAuth,
  optionalAuth,
  requireCsrf,
  rejectCrossSiteWrites,
};

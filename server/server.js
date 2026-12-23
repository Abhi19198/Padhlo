/**
 * Padhlo server — serves the static frontend and a small REST API.
 *
 * Run locally: npm install && npm start  (SQLite, http://localhost:3000)
 * Production: DATABASE_URL must point to Neon PostgreSQL; SQLite is
 * refused in production unless PADHLO_ALLOW_SQLITE_IN_PRODUCTION=1 is set
 * for a documented non-production override. Email uses Brevo only when
 * EMAIL_TRANSPORT=brevo plus BREVO_API_KEY/EMAIL_FROM are configured.
 * See .env.example and render.yaml for the free-stack configuration.
 *
 * Browser auth uses an opaque server-side session in an HttpOnly cookie.
 * State-changing authenticated requests also require X-CSRF-Token matching
 * the padhlo_csrf double-submit cookie. Bearer/JWT browser auth is removed.
 *
 * API highlights:
 *   POST /api/auth/signup|login|logout
 *   GET  /api/auth/me
 *   POST /api/auth/verify-email|resend-verification
 *   POST /api/auth/forgot-password|reset-password|change-password
 *   GET|PATCH /api/me/profile
 *   GET  /api/me/export
 *   DELETE /api/me
 *   GET|POST /api/journey, quiz attempts, dashboard and topic progress
 *
 * Passwords are bcrypt-hashed. Session and account-action tokens are stored
 * only as SHA-256 hashes. Verification/reset tokens expire and are single-use.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');

const db = require('./db');
const {
  hashPassword, checkPassword, randomToken, hashToken,
  setSessionCookies, clearSessionCookies, createSession,
  revokeRequestSession, requireAuth, optionalAuth, requireCsrf, rejectCrossSiteWrites,
} = require('./auth');
const { createEmailService } = require('./email');
const { createErrorReporter, sanitizeErrorMessage } = require('./observability');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 3000);

/** Roadmap catalog loaded from data.js so server and frontend agree. */
function loadCatalog() {
  const code = fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8');
  const sandbox = {};
  vm.createContext(sandbox);
  const skills = vm.runInContext(`${code}\nskillsData;`, sandbox);
  const catalog = new Map();
  for (const skill of skills || []) {
    catalog.set(skill.id, {
      id: skill.id,
      title: skill.title,
      topics: (skill.roadmap || []).map((step) => ({
        topicId: step.topicId,
        title: step.step,
      })),
      resources: [...(skill.youtube || []), ...(skill.courses || [])]
        .filter((resource) => resource.resourceId)
        .map((resource) => ({
          resourceId: resource.resourceId,
          name: resource.name,
          roadmapId: skill.id,
        })),
    });
  }
  return catalog;
}

const CATALOG = loadCatalog();
const VALID_SKILL_IDS = new Set(CATALOG.keys());
const VALID_RESOURCE_IDS = new Set(
  [...CATALOG.values()].flatMap((roadmap) => roadmap.resources.map((r) => r.resourceId))
);
const VALID_BOOKMARK_IDS = new Set([
  ...[...VALID_SKILL_IDS].map((id) => `roadmap:${id}`),
  ...VALID_RESOURCE_IDS,
]);
const FEEDBACK_TYPES = new Set(['broken_link', 'content', 'bug', 'other']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOPIC_STATUSES = new Set(['not_started', 'in_progress', 'completed']);
const ROADMAP_STATUSES = new Set(['active', 'paused', 'completed']);

function isValidTopic(roadmapId, topicId) {
  const roadmap = CATALOG.get(roadmapId);
  return Boolean(roadmap && roadmap.topics.some((t) => t.topicId === topicId));
}

async function buildDashboard(userId) {
  const userRoadmaps = await db.getUserRoadmaps(userId);
  const progress = await db.getTopicProgress(userId);
  const completedByRoadmap = new Map();
  for (const row of progress) {
    if (row.status !== 'completed') continue;
    if (!completedByRoadmap.has(row.roadmapId)) completedByRoadmap.set(row.roadmapId, new Set());
    completedByRoadmap.get(row.roadmapId).add(row.topicId);
  }

  const roadmaps = userRoadmaps
    .filter((r) => CATALOG.has(r.roadmapId))
    .map((r) => {
      const catalog = CATALOG.get(r.roadmapId);
      const completed = completedByRoadmap.get(r.roadmapId) || new Set();
      const nextTopic = catalog.topics.find((t) => !completed.has(t.topicId)) || null;
      return {
        roadmapId: r.roadmapId,
        title: catalog.title,
        status: r.status,
        isRecommended: r.isRecommended,
        completedTopics: completed.size,
        totalTopics: catalog.topics.length,
        percent: catalog.topics.length
          ? Math.round((completed.size / catalog.topics.length) * 100)
          : 0,
        nextTopicId: nextTopic ? nextTopic.topicId : null,
        nextTopicTitle: nextTopic ? nextTopic.title : null,
      };
    });

  const recommended = roadmaps.find((r) => r.isRecommended) || roadmaps[0] || null;
  const continueRoadmap = roadmaps.find((r) => r.nextTopicId)
    || null;
  const completedTopics = roadmaps.reduce((sum, r) => sum + r.completedTopics, 0);
  const totalTopics = [...CATALOG.values()].reduce((sum, r) => sum + r.topics.length, 0);
  const attempts = await db.listQuizAttempts(userId);

  return {
    recommendedRoadmapId: recommended ? recommended.roadmapId : null,
    roadmaps,
    completedTopicKeys: progress
      .filter((r) => r.status === 'completed')
      .map((r) => `${r.roadmapId}:${r.topicId}`),
    totals: {
      completedTopics,
      totalTopics,
      percent: totalTopics ? Math.round((completedTopics / totalTopics) * 100) : 0,
      roadmapsStarted: roadmaps.length,
    },
    continueLearning: continueRoadmap
      ? {
        roadmapId: continueRoadmap.roadmapId,
        roadmapTitle: continueRoadmap.title,
        topicId: continueRoadmap.nextTopicId,
        topicTitle: continueRoadmap.nextTopicTitle,
      }
      : null,
    latestQuiz: attempts[0] || null,
    bookmarks: await db.listBookmarks(userId),
  };
}

function validateQuizPayload(body) {
  const { answers, recommendedRoadmapId, runnerUpIds = [], quizVersion = 1 } = body || {};
  if (!Array.isArray(answers) || answers.length > 20
      || answers.some((a) => typeof a !== 'string' || a.length > 64)) {
    return { error: 'answers must be an array of short strings' };
  }
  if (!VALID_SKILL_IDS.has(recommendedRoadmapId)) {
    return { error: 'recommendedRoadmapId must be a known roadmap id' };
  }
  if (!Array.isArray(runnerUpIds) || runnerUpIds.length > 10
      || runnerUpIds.some((id) => !VALID_SKILL_IDS.has(id))) {
    return { error: 'runnerUpIds must be known roadmap ids' };
  }
  if (!Number.isInteger(quizVersion) || quizVersion < 1 || quizVersion > 100) {
    return { error: 'quizVersion must be a positive integer' };
  }
  return { value: { answers, recommendedRoadmapId, runnerUpIds, quizVersion } };
}

function validateConfiguredOrigin(optionValue) {
  const raw = optionValue || process.env.PADHLO_APP_ORIGIN || process.env.APP_BASE_URL || '';
  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('APP_BASE_URL must be set to the public HTTPS origin in production');
    }
    return null;
  }
  let parsed;
  try { parsed = new URL(raw); } catch { throw new Error('APP_BASE_URL is not a valid URL'); }
  if (!['http:', 'https:'].includes(parsed.protocol)
      || parsed.username || parsed.password || parsed.search || parsed.hash
      || !['', '/'].includes(parsed.pathname)) {
    throw new Error('APP_BASE_URL must be an origin without credentials, path, query, or fragment');
  }
  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
    throw new Error('APP_BASE_URL must use HTTPS in production');
  }
  return parsed.origin;
}

function createApp(options = {}) {
  const app = express();
  const authRateLimit = {
    max: options.authRateLimit?.max ?? Number(process.env.PADHLO_AUTH_RATE_LIMIT || 30),
    windowMs: options.authRateLimit?.windowMs ?? 15 * 60 * 1000,
  };
  const feedbackRateLimit = {
    max: options.feedbackRateLimit?.max ?? Number(process.env.PADHLO_FEEDBACK_RATE_LIMIT || 10),
    windowMs: options.feedbackRateLimit?.windowMs ?? 15 * 60 * 1000,
  };
  for (const [name, limit] of [['auth', authRateLimit], ['feedback', feedbackRateLimit]]) {
    if (!Number.isFinite(limit.max) || limit.max < 1
        || !Number.isFinite(limit.windowMs) || limit.windowMs < 1000) {
      throw new Error(`${name} rate limit configuration is invalid`);
    }
    limit.max = Math.floor(limit.max);
  }
  const configuredOrigin = validateConfiguredOrigin(options.appOrigin);
  const rateHits = new Map();
  let lastRateCleanup = Date.now();
  // Fail fast on unsafe production configuration (SQLite on an ephemeral
  // free host, Brevo selected without its secret/sender, bad Sentry DSN).
  db.validateDatabaseConfig(db.resolveDatabaseConfig());
  const emailService = options.emailService || createEmailService();
  const errorReporter = options.errorReporter || createErrorReporter();
  app.locals.emailService = emailService;
  app.locals.errorReporter = errorReporter;

  app.disable('x-powered-by');
  // Only trust X-Forwarded-* when the operator explicitly says a trusted
  // reverse proxy (for example a free host's HTTPS edge) sits in front.
  const trustProxy = options.trustProxy ?? process.env.PADHLO_TRUST_PROXY;
  if (trustProxy === true || trustProxy === '1' || trustProxy === 'true') {
    app.set('trust proxy', 1);
  }

  // Request IDs, security headers, structured request logging.
  app.use((req, res, next) => {
    const suppliedRequestId = req.get('X-Request-Id') || '';
    req.requestId = /^[A-Za-z0-9._-]{1,128}$/.test(suppliedRequestId)
      ? suppliedRequestId : crypto.randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure || process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' https: data:",
      "connect-src 'self' https://ok.surf",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '));
    const started = Date.now();
    res.on('finish', () => {
      if (process.env.NODE_ENV === 'test' || process.env.PADHLO_LOG === '0') return;
      // eslint-disable-next-line no-console
      console.log(JSON.stringify({
        level: 'info',
        msg: 'request',
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - started,
      }));
    });
    next();
  });

  app.use(express.json({ limit: '64kb' }));
  app.use('/api', rejectCrossSiteWrites);

  const fail = (req, res, status, error) => res.status(status).json({ error, requestId: req.requestId });

  // In-memory rate limits (per app instance; use a shared store if the app
  // ever runs multiple instances).
  function makeRateLimiter(limit) {
    return (req, res, next) => {
      const now = Date.now();
      if (now - lastRateCleanup > 60000 || rateHits.size > 10000) {
        for (const [oldKey, timestamps] of rateHits) {
          const fresh = timestamps.filter((t) => now - t < 15 * 60 * 1000);
          if (fresh.length) rateHits.set(oldKey, fresh);
          else rateHits.delete(oldKey);
        }
        lastRateCleanup = now;
      }
      const key = `${req.ip || 'unknown'}:${req.path}`;
      const hits = (rateHits.get(key) || []).filter((t) => now - t < limit.windowMs);
      if (hits.length >= limit.max) {
        res.setHeader('Retry-After', String(Math.ceil(limit.windowMs / 1000)));
        return fail(req, res, 429, 'Too many attempts. Please try again later.');
      }
      hits.push(now);
      rateHits.set(key, hits);
      return next();
    };
  }
  const limitAuth = makeRateLimiter(authRateLimit);
  const limitFeedback = makeRateLimiter(feedbackRateLimit);

  // Static allowlist: only public frontend assets may be served. This keeps
  // server code, tests, docs, scripts, backups, databases and config files
  // unreachable even if they exist inside the deployment directory.
  const PUBLIC_STATIC_PATHS = new Set([
    '/', '/index.html', '/style.css', '/script.js', '/data.js',
    '/favicon.svg', '/og-image.svg', '/site.webmanifest',
  ]);
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/') || PUBLIC_STATIC_PATHS.has(req.path)
        || ['/robots.txt', '/sitemap.xml'].includes(req.path)
        || /^\/roadmaps\/[^/]+$/.test(req.path)
        || /^\/(journey|news|profile|settings|privacy|terms|forgot-password|reset-password|verify-email|path-finder|feedback)$/.test(req.path)) {
      return next();
    }
    return fail(req, res, 404, 'Not found');
  });

  const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
  const RESET_TTL_MS = 45 * 60 * 1000;

  function appOrigin(req) {
    if (configuredOrigin) return configuredOrigin;
    const forwardedHost = app.get('trust proxy')
      ? req.get('X-Forwarded-Host')?.split(',')[0].trim()
      : null;
    return `${req.protocol}://${forwardedHost || req.get('Host')}`;
  }

  function xmlEscape(value) {
    return String(value).replace(/[<>&'"]/g, (ch) => ({
      '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;',
    }[ch]));
  }

  async function sendAccountEmail(req, user, purpose) {
    const token = randomToken(32);
    const ttl = purpose === 'verify_email' ? VERIFY_TTL_MS : RESET_TTL_MS;
    await db.createAuthToken({
      userId: user.id,
      purpose,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + ttl).toISOString(),
    });
    const page = purpose === 'verify_email' ? 'verify-email' : 'reset-password';
    const link = `${appOrigin(req)}/?page=${page}&token=${encodeURIComponent(token)}`;
    const isVerify = purpose === 'verify_email';
    return emailService.send({
      to: user.email,
      purpose,
      subject: isVerify ? 'Verify your Padhlo email' : 'Reset your Padhlo password',
      text: isVerify
        ? `Welcome to Padhlo. Verify your email within 24 hours: ${link}\n\nIf you did not create this account, ignore this email.`
        : `Reset your Padhlo password within 45 minutes: ${link}\n\nIf you did not request this, ignore this email. Your password will not change.`,
    });
  }

  async function startSession(req, res, user) {
    // Rotation: any session presented during login/signup/password change is
    // revoked before the replacement session is issued.
    await revokeRequestSession(req);
    const session = await createSession(user.id);
    setSessionCookies(res, session.sessionToken, session.csrfToken);
    return session;
  }

  async function consumeAccountToken(rawToken, purpose) {
    if (typeof rawToken !== 'string' || rawToken.length < 20 || rawToken.length > 200) return null;
    const record = await db.findAuthToken(hashToken(rawToken), purpose);
    if (!record || record.usedAt || Date.parse(record.expiresAt) <= Date.now()) return null;
    if (!await db.consumeAuthToken(record.id)) return null;
    return record;
  }

  const authWrite = [requireAuth, requireCsrf];
  let readyCache = { checkedAt: 0, ok: false };

  // --- Health ---
  app.get('/api/health/live', (req, res) => res.json({ ok: true, requestId: req.requestId }));
  app.get('/api/health/ready', async (req, res) => {
    const now = Date.now();
    if (now - readyCache.checkedAt < 5000) {
      return readyCache.ok
        ? res.json({ ok: true, requestId: req.requestId })
        : fail(req, res, 503, 'Database not ready');
    }
    try {
      readyCache = { checkedAt: now, ok: Boolean(await db.pingDb()) };
      if (!readyCache.ok) throw new Error('db not ready');
      return res.json({ ok: true, requestId: req.requestId });
    } catch {
      readyCache = { checkedAt: now, ok: false };
      return fail(req, res, 503, 'Database not ready');
    }
  });

  // --- Auth ---
  app.post('/api/auth/signup', limitAuth, async (req, res) => {
    const { name, email, password } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
      return fail(req, res, 400, 'Name is required');
    }
    if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
      return fail(req, res, 400, 'A valid email is required');
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      return fail(req, res, 400, 'Password must be at least 8 characters');
    }
    const cleanEmail = email.trim().toLowerCase();
    if (await db.findUserByEmail(cleanEmail)) {
      return fail(req, res, 409, 'An account with this email already exists');
    }
    let user;
    try {
      user = await db.createUser({
        name: name.trim(),
        email: cleanEmail,
        passwordHash: await hashPassword(password),
      });
    } catch (error) {
      if (error?.code === '23505' || /UNIQUE constraint failed/i.test(error?.message || '')) {
        return fail(req, res, 409, 'An account with this email already exists');
      }
      throw error;
    }
    const emailResult = await sendAccountEmail(req, user, 'verify_email');
    await startSession(req, res, user);
    return res.status(201).json({
      user,
      emailVerification: emailResult.queued
        ? 'sent_or_queued'
        : (emailResult.reason === 'provider_not_configured' ? 'not_configured' : 'send_failed'),
      message: emailResult.queued
        ? 'Account created. Check your email to verify your account.'
        : (emailResult.reason === 'provider_not_configured'
          ? 'Account created. Email delivery is not configured yet, so verification is pending.'
          : 'Account created, but the verification email could not be sent. Please try resending it later.'),
    });
  });

  app.post('/api/auth/login', limitAuth, async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string'
        || email.length > 254 || password.length > 200) {
      return fail(req, res, 400, 'Email and password are required');
    }
    const record = await db.findUserByEmail(email.trim().toLowerCase());
    // Compare against a dummy bcrypt hash for unknown accounts so response
    // timing does not reveal whether the email is registered.
    const passwordHash = record?.password_hash
      || '$2b$10$3y2yW7fBn4pTkQF3VY8yj.G9kV4ZSc13.h1ChIJDcEK7fXAx0xF1G';
    const passwordMatches = await checkPassword(password, passwordHash);
    if (!record || !passwordMatches) {
      return fail(req, res, 401, 'Invalid email or password');
    }
    const user = await db.findUserById(record.id);
    await startSession(req, res, user);
    return res.json({ user });
  });

  app.post('/api/auth/logout', ...authWrite, async (req, res) => {
    await revokeRequestSession(req);
    clearSessionCookies(res);
    return res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: req.user }));

  app.post('/api/auth/verify-email', limitAuth, async (req, res) => {
    const record = await consumeAccountToken(req.body?.token, 'verify_email');
    if (!record) return fail(req, res, 400, 'This verification link is invalid or has expired');
    const user = await db.markEmailVerified(record.userId);
    return res.json({ ok: true, user, message: 'Email verified. You can now use your account.' });
  });

  app.post('/api/auth/resend-verification', limitAuth, async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const record = EMAIL_RE.test(email) ? await db.findUserByEmail(email) : null;
    if (record && !record.email_verified_at) {
      await sendAccountEmail(req, await db.findUserById(record.id), 'verify_email');
    }
    // Identical response whether the account exists or is already verified.
    return res.json({
      ok: true,
      message: 'If an unverified account exists for that email, a verification link will be sent.',
    });
  });

  app.post('/api/auth/forgot-password', limitAuth, async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const record = EMAIL_RE.test(email) ? await db.findUserByEmail(email) : null;
    if (record) {
      await sendAccountEmail(req, await db.findUserById(record.id), 'reset_password');
    }
    // Identical response whether or not the account exists.
    return res.json({
      ok: true,
      message: 'If an account exists for that email, a password reset link will be sent.',
    });
  });

  app.post('/api/auth/reset-password', limitAuth, async (req, res) => {
    const { token, password } = req.body || {};
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      return fail(req, res, 400, 'Password must be at least 8 characters');
    }
    const record = await consumeAccountToken(token, 'reset_password');
    if (!record) return fail(req, res, 400, 'This password reset link is invalid or has expired');
    await db.updateUserPassword(record.userId, await hashPassword(password));
    await db.invalidateAuthTokens(record.userId, 'reset_password');
    await db.revokeAllSessions(record.userId);
    clearSessionCookies(res);
    return res.json({ ok: true, message: 'Password updated. Log in with your new password.' });
  });

  app.post('/api/auth/change-password', limitAuth, ...authWrite, async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || currentPassword.length > 200
        || typeof newPassword !== 'string'
        || newPassword.length < 8 || newPassword.length > 200) {
      return fail(req, res, 400, 'New password must be at least 8 characters');
    }
    const record = await db.findUserAuthById(req.user.id);
    if (!record || !(await checkPassword(currentPassword, record.password_hash))) {
      return fail(req, res, 401, 'Current password is incorrect');
    }
    await db.updateUserPassword(req.user.id, await hashPassword(newPassword));
    await db.invalidateAuthTokens(req.user.id, 'reset_password');
    await db.revokeAllSessions(req.user.id);
    // Rotate: issue a fresh session for this browser only.
    const session = await createSession(req.user.id);
    setSessionCookies(res, session.sessionToken, session.csrfToken);
    return res.json({ ok: true, user: await db.findUserById(req.user.id), message: 'Password updated.' });
  });

  // --- Profile, export and deletion ---
  app.get('/api/me/profile', requireAuth, (req, res) => res.json({ user: req.user }));

  app.patch('/api/me/profile', ...authWrite, async (req, res) => {
    const name = req.body?.name;
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
      return fail(req, res, 400, 'Name is required');
    }
    return res.json({ user: await db.updateUserName(req.user.id, name.trim()) });
  });

  app.get('/api/me/export', requireAuth, async (req, res) => {
    const data = {
      exportedAt: new Date().toISOString(),
      profile: req.user,
      journey: { visitedRoadmapIds: await db.getJourney(req.user.id) },
      quizAttempts: await db.listQuizAttempts(req.user.id),
      roadmaps: await db.getUserRoadmaps(req.user.id),
      topicProgress: await db.getTopicProgress(req.user.id),
      bookmarks: await db.listBookmarks(req.user.id),
      feedbackReports: await db.listFeedbackForUser(req.user.id),
    };
    res.setHeader('Content-Disposition', 'attachment; filename="padhlo-data-export.json"');
    return res.json(data);
  });

  app.delete('/api/me', limitAuth, ...authWrite, async (req, res) => {
    const password = req.body?.password;
    const record = await db.findUserAuthById(req.user.id);
    if (typeof password !== 'string' || password.length > 200 || !record
        || !(await checkPassword(password, record.password_hash))) {
      return fail(req, res, 401, 'Password is incorrect');
    }
    await db.deleteUser(req.user.id);
    clearSessionCookies(res);
    return res.json({ ok: true, message: 'Your Padhlo account and saved progress have been deleted.' });
  });

  // --- Journey (visited roadmaps, backward compatible) ---
  app.get('/api/journey', requireAuth, async (req, res) => {
    return res.json({ visited: await db.getJourney(req.user.id) });
  });

  app.post('/api/journey', ...authWrite, async (req, res) => {
    const { visited } = req.body || {};
    if (!Array.isArray(visited)) {
      return fail(req, res, 400, 'visited must be an array of roadmap ids');
    }
    const clean = [...new Set(visited.filter((id) => typeof id === 'string' && VALID_SKILL_IDS.has(id)))];
    return res.json({ visited: await db.saveJourney(req.user.id, clean) });
  });

  // --- Quiz attempts ---
  app.post('/api/quiz-attempts', ...authWrite, async (req, res) => {
    const { error, value } = validateQuizPayload(req.body);
    if (error) return fail(req, res, 400, error);
    const attempt = await db.saveQuizAttempt(req.user.id, value);
    return res.status(201).json({ attempt });
  });

  app.get('/api/quiz-attempts', requireAuth, async (req, res) => {
    return res.json({ attempts: await db.listQuizAttempts(req.user.id) });
  });

  // --- Dashboard / progress ---
  app.get('/api/dashboard', requireAuth, async (req, res) => {
    return res.json({ dashboard: await buildDashboard(req.user.id) });
  });

  app.put('/api/me/roadmaps/:roadmapId', ...authWrite, async (req, res) => {
    const { roadmapId } = req.params;
    const status = req.body?.status || 'active';
    if (!VALID_SKILL_IDS.has(roadmapId)) return fail(req, res, 404, 'Unknown roadmap id');
    if (!ROADMAP_STATUSES.has(status)) return fail(req, res, 400, 'Invalid roadmap status');
    const roadmap = await db.upsertUserRoadmap(req.user.id, roadmapId, { status });
    return res.json({ roadmap, dashboard: await buildDashboard(req.user.id) });
  });

  app.put('/api/me/roadmaps/:roadmapId/topics/:topicId', ...authWrite, async (req, res) => {
    const { roadmapId, topicId } = req.params;
    const status = req.body?.status;
    if (!VALID_SKILL_IDS.has(roadmapId)) return fail(req, res, 404, 'Unknown roadmap id');
    if (!isValidTopic(roadmapId, topicId)) return fail(req, res, 404, 'Unknown topic id');
    if (!TOPIC_STATUSES.has(status)) return fail(req, res, 400, 'Invalid topic status');
    const progress = await db.setTopicProgress(req.user.id, roadmapId, topicId, status);
    return res.json({ progress, dashboard: await buildDashboard(req.user.id) });
  });

  // Merge guest progress after login. Union only: completed topics are
  // never downgraded, unknown ids are dropped.
  app.post('/api/me/progress/merge', ...authWrite, async (req, res) => {
    const { visited = [], completedTopics = [], quiz = null, bookmarks = [] } = req.body || {};
    if (!Array.isArray(visited) || !Array.isArray(completedTopics) || !Array.isArray(bookmarks)) {
      return fail(req, res, 400, 'visited, completedTopics and bookmarks must be arrays');
    }
    let validatedQuiz = null;
    if (quiz) {
      const { error, value } = validateQuizPayload(quiz);
      if (error) return fail(req, res, 400, error);
      validatedQuiz = value;
    }
    const cleanVisited = [...new Set([
      ...await db.getJourney(req.user.id),
      ...visited.filter((id) => typeof id === 'string' && VALID_SKILL_IDS.has(id)),
    ])];
    await db.saveJourney(req.user.id, cleanVisited);

    let mergedTopics = 0;
    for (const item of completedTopics.slice(0, 200)) {
      const roadmapId = item?.roadmapId;
      const topicId = item?.topicId;
      if (isValidTopic(roadmapId, topicId)) {
        await db.setTopicProgress(req.user.id, roadmapId, topicId, 'completed');
        mergedTopics += 1;
      }
    }

    const savedQuiz = validatedQuiz
      ? await db.saveQuizAttempt(req.user.id, validatedQuiz) : null;

    const cleanBookmarks = [...new Set(
      bookmarks.filter((id) => typeof id === 'string' && VALID_BOOKMARK_IDS.has(id))
    )].slice(0, 200);
    const mergedBookmarks = await db.mergeBookmarks(req.user.id, cleanBookmarks);

    return res.json({
      visited: cleanVisited,
      mergedTopics,
      bookmarks: mergedBookmarks,
      quiz: savedQuiz,
      dashboard: await buildDashboard(req.user.id),
    });
  });

  // --- Feedback / broken-link reports (public, rate-limited) ---
  app.post('/api/feedback', limitFeedback, optionalAuth, async (req, res) => {
    const {
      type, message, pageUrl = null, roadmapId = null, resourceId = null, website = '',
    } = req.body || {};
    // Honeypot: real users never fill this hidden field. Pretend success so
    // simple bots do not learn which check caught them.
    if (typeof website === 'string' && website.trim()) {
      return res.status(201).json({ ok: true, message: 'Thanks — your feedback was received.' });
    }
    if (!FEEDBACK_TYPES.has(type)) {
      return fail(req, res, 400, 'Choose a feedback type');
    }
    if (typeof message !== 'string' || message.trim().length < 3 || message.trim().length > 2000) {
      return fail(req, res, 400, 'Write a short message (3 to 2000 characters)');
    }
    if (roadmapId !== null && !VALID_SKILL_IDS.has(roadmapId)) {
      return fail(req, res, 400, 'Unknown roadmap id');
    }
    if (resourceId !== null && !VALID_RESOURCE_IDS.has(resourceId)) {
      return fail(req, res, 400, 'Unknown resource id');
    }
    let cleanPageUrl = null;
    if (pageUrl !== null && pageUrl !== '') {
      if (typeof pageUrl !== 'string' || pageUrl.length > 500) {
        return fail(req, res, 400, 'Invalid page URL');
      }
      try {
        const parsed = new URL(pageUrl, 'https://padhlo.local');
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('bad protocol');
        // Store only path + non-sensitive query keys, never a user-supplied
        // host and never account-action tokens from reset/verify URLs.
        for (const key of [...parsed.searchParams.keys()]) {
          if (/token|password|secret|code|key|auth|session/i.test(key)) {
            parsed.searchParams.delete(key);
          }
        }
        const query = parsed.searchParams.toString();
        cleanPageUrl = `${parsed.pathname}${query ? `?${query}` : ''}`.slice(0, 500);
      } catch {
        return fail(req, res, 400, 'Invalid page URL');
      }
    }
    const report = await db.createFeedback({
      userId: req.user?.id || null,
      type,
      pageUrl: cleanPageUrl,
      roadmapId,
      resourceId,
      message: message.trim(),
    });
    return res.status(201).json({
      ok: true,
      feedback: { id: report.id, type: report.type, status: report.status },
      message: 'Thanks — your feedback was received.',
    });
  });

  // --- Bookmarks (roadmaps and resources) ---
  app.get('/api/me/bookmarks', requireAuth, async (req, res) => {
    return res.json({ bookmarks: await db.listBookmarks(req.user.id) });
  });

  app.post('/api/me/bookmarks', ...authWrite, async (req, res) => {
    const { resourceId } = req.body || {};
    if (!VALID_BOOKMARK_IDS.has(resourceId)) {
      return fail(req, res, 400, 'Unknown bookmark id');
    }
    return res.status(201).json({ bookmarks: await db.addBookmark(req.user.id, resourceId) });
  });

  app.post('/api/me/bookmarks/merge', ...authWrite, async (req, res) => {
    const { bookmarks = [] } = req.body || {};
    if (!Array.isArray(bookmarks)) return fail(req, res, 400, 'bookmarks must be an array');
    const clean = [...new Set(
      bookmarks.filter((id) => typeof id === 'string' && VALID_BOOKMARK_IDS.has(id))
    )].slice(0, 200);
    return res.json({ bookmarks: await db.mergeBookmarks(req.user.id, clean) });
  });

  app.delete('/api/me/bookmarks/:resourceId', ...authWrite, async (req, res) => {
    const { resourceId } = req.params;
    if (!VALID_BOOKMARK_IDS.has(resourceId)) {
      return fail(req, res, 400, 'Unknown bookmark id');
    }
    return res.json({ bookmarks: await db.removeBookmark(req.user.id, resourceId) });
  });

  // --- SEO / shareable clean routes ---
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain').send([
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      'Disallow: /profile',
      'Disallow: /settings',
      'Disallow: /journey',
      'Disallow: /forgot-password',
      'Disallow: /reset-password',
      'Disallow: /verify-email',
      `Sitemap: ${appOrigin(req)}/sitemap.xml`,
      '',
    ].join('\n'));
  });

  app.get('/sitemap.xml', (req, res) => {
    const origin = appOrigin(req);
    const paths = [
      '/', '/path-finder', '/news', '/privacy', '/terms',
      ...[...CATALOG.keys()].map((id) => `/roadmaps/${id}`),
    ];
    const urls = paths.map((pathName) => (
      `  <url><loc>${xmlEscape(origin + pathName)}</loc></url>`
    )).join('\n');
    res.type('application/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n`
      + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
      + `${urls}\n</urlset>\n`
    );
  });

  const cleanPages = new Set([
    'journey', 'news', 'profile', 'settings', 'privacy', 'terms',
    'forgot-password', 'reset-password', 'verify-email', 'path-finder', 'feedback',
  ]);
  app.get(['/roadmaps/:roadmapId', '/:page'], (req, res, next) => {
    const isRoadmap = req.path.startsWith('/roadmaps/');
    if (isRoadmap && !VALID_SKILL_IDS.has(req.params.roadmapId)) return next();
    if (!isRoadmap && !cleanPages.has(req.params.page)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(path.join(ROOT, 'index.html'));
  });

  // --- Static frontend ---
  app.use(express.static(ROOT, {
    dotfiles: 'ignore',
    index: 'index.html',
    setHeaders(res, filePath) {
      if (filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (/\.(css|js|svg|webmanifest|txt)$/.test(filePath)) {
        // No content hashing yet, so keep this short; ETag revalidation
        // still avoids re-downloading unchanged assets.
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
    },
  }));

  app.use('/api', (req, res) => fail(req, res, 404, 'Unknown API endpoint'));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err?.type === 'entity.too.large' ? 413
      : (err?.type === 'entity.parse.failed' ? 400 : 500);
    // eslint-disable-next-line no-console
    console.error(JSON.stringify({
      level: 'error', msg: 'unhandled', requestId: req.requestId,
      error: sanitizeErrorMessage(err),
    }));
    errorReporter.captureException(err, {
      requestId: req.requestId, method: req.method, path: req.path,
    }).catch(() => {});
    return fail(req, res, status, status === 413
      ? 'Request body too large'
      : (status === 400 ? 'Invalid JSON body' : 'Internal server error'));
  });

  return app;
}

if (require.main === module) {
  const HOST = process.env.HOST || '0.0.0.0';
  let server = null;
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    // eslint-disable-next-line no-console
    console.log(`[padhlo] ${signal} received, shutting down gracefully`);
    const force = setTimeout(() => process.exit(1), 10000);
    force.unref();
    const finish = async () => {
      clearTimeout(force);
      await db.closeDb().catch(() => {});
      process.exit(0);
    };
    if (server) server.close(finish);
    else finish();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  (async () => {
    const info = await db.initDb();
    const app = createApp();
    server = app.listen(PORT, HOST, () => {
      // eslint-disable-next-line no-console
      console.log(`[padhlo] server running at http://${HOST}:${PORT} (database: ${info.driver})`);
    });
  })().catch((error) => {
    // eslint-disable-next-line no-console
    console.error(JSON.stringify({
      level: 'error', msg: 'startup_failed', error: sanitizeErrorMessage(error),
    }));
    process.exit(1);
  });
}

module.exports = { createApp, validateConfiguredOrigin, VALID_SKILL_IDS, VALID_RESOURCE_IDS, VALID_BOOKMARK_IDS, CATALOG, buildDashboard };

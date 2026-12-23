/**
 * API tests for the Padhlo backend — boots the real Express server on an
 * ephemeral port with a throwaway SQLite file and exercises the auth and
 * journey endpoints over HTTP with the global fetch.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

// Temp DB, set BEFORE requiring the server.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'padhlo-api-test-'));
process.env.PADHLO_DB = path.join(tmpDir, 'test.db');
process.env.PADHLO_DB_DRIVER = 'sqlite';
delete process.env.DATABASE_URL;

const { createApp } = require('../server/server');
const { createEmailService } = require('../server/email');
const db = require('../server/db');

let base;
let server;
const emailService = createEmailService({ transport: 'memory' });

test.before(async () => {
  const app = createApp({ emailService });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await db.closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function makeJar() {
  return { cookies: new Map() };
}

function jarCookieHeader(jar) {
  return [...jar.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function updateJar(jar, headers) {
  const setCookies = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : [headers.get('set-cookie')].filter(Boolean);
  for (const line of setCookies) {
    const [pair] = line.split(';');
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (!value || /max-age=0/i.test(line)) jar.cookies.delete(name);
    else jar.cookies.set(name, value);
  }
  return setCookies;
}

async function req(p, {
  method = 'GET', body = undefined, jar = undefined, headers: extra = {}, csrf = true,
} = {}) {
  const headers = { 'Content-Type': 'application/json', ...extra };
  if (jar?.cookies.size) headers.Cookie = jarCookieHeader(jar);
  if (jar && csrf && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrfToken = jar.cookies.get('padhlo_csrf');
    if (csrfToken) headers['X-CSRF-Token'] = decodeURIComponent(csrfToken);
  }
  const res = await fetch(base + p, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookies = jar ? updateJar(jar, res.headers) : [];
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers, setCookies };
}

function latestEmailToken(email, purpose) {
  const message = [...emailService.outbox].reverse()
    .find((m) => m.to === email && m.purpose === purpose);
  assert.ok(message, `missing ${purpose} email for ${email}`);
  const match = message.text.match(/token=([A-Za-z0-9_-]+)/);
  assert.ok(match, 'email does not contain a token link');
  return decodeURIComponent(match[1]);
}

const jar = makeJar();

test('static frontend is served and server internals are not', async () => {
  const home = await fetch(base + '/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Padhlo/);
  assert.equal((await req('/server/server.js')).status, 404);
  assert.equal((await req('/data/padhlo.db')).status, 404);
  assert.equal((await req('/api/nope')).status, 404);
});

test('signup creates a user, hashes the password, and sets cookie session', async () => {
  const { status, data, setCookies } = await req('/api/auth/signup', {
    method: 'POST', jar,
    body: { name: 'Test Explorer', email: 'test@padhlo.dev', password: 'hunter2-hunter2' },
  });
  assert.equal(status, 201);
  assert.equal(data.user.email, 'test@padhlo.dev');
  assert.equal(data.user.name, 'Test Explorer');
  assert.equal(data.user.emailVerified, false);
  assert.ok(!('token' in data), 'session token leaked in JSON response');
  assert.ok(!('password_hash' in data.user), 'password hash leaked in response');
  const sessionCookie = setCookies.find((c) => c.startsWith('padhlo_session='));
  const csrfCookie = setCookies.find((c) => c.startsWith('padhlo_csrf='));
  assert.ok(sessionCookie, 'missing session cookie');
  assert.match(sessionCookie, /HttpOnly/i);
  assert.match(sessionCookie, /SameSite=Lax/i);
  assert.match(sessionCookie, /Path=\//i);
  assert.ok(csrfCookie, 'missing CSRF cookie');
  assert.doesNotMatch(csrfCookie, /HttpOnly/i);
  const stored = await db.findUserByEmail('test@padhlo.dev');
  assert.ok(stored.password_hash.startsWith('$2b$'), 'password not bcrypt-hashed');
  assert.notEqual(stored.password_hash, 'hunter2-hunter2');
  // Only hashes of session/CSRF tokens are stored.
  const sessionRow = db.getDb().prepare('SELECT * FROM sessions WHERE user_id = ?').get(stored.id);
  assert.ok(sessionRow.token_hash.length >= 64);
  assert.notEqual(sessionRow.token_hash, jar.cookies.get('padhlo_session'));
});

test('email verification token is single-use and marks the user verified', async () => {
  const token = latestEmailToken('test@padhlo.dev', 'verify_email');
  assert.equal((await req('/api/auth/verify-email', {
    method: 'POST', body: { token: 'not-a-real-token-value' },
  })).status, 400);
  const verified = await req('/api/auth/verify-email', {
    method: 'POST', body: { token },
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.data.user.emailVerified, true);
  assert.equal((await req('/api/auth/verify-email', {
    method: 'POST', body: { token },
  })).status, 400, 'verification token must be single-use');
  const me = await req('/api/auth/me', { jar });
  assert.equal(me.data.user.emailVerified, true);
});

test('signup validation and duplicate email', async () => {
  assert.equal((await req('/api/auth/signup', {
    method: 'POST', body: { name: 'X', email: 'x@padhlo.dev', password: 'short' },
  })).status, 400, 'short password must be rejected');
  assert.equal((await req('/api/auth/signup', {
    method: 'POST', body: { name: 'X', email: 'not-an-email', password: 'long-enough-1' },
  })).status, 400, 'bad email must be rejected');
  assert.equal((await req('/api/auth/signup', {
    method: 'POST', body: { name: 'Again', email: 'test@padhlo.dev', password: 'another-long-1' },
  })).status, 409, 'duplicate email must be rejected');
});

test('login rejects a wrong password, rotates the session, and revokes the old one', async () => {
  assert.equal((await req('/api/auth/login', {
    method: 'POST', body: { email: 'test@padhlo.dev', password: 'wrong-password' },
  })).status, 401);
  const oldSession = jar.cookies.get('padhlo_session');
  const { status, data } = await req('/api/auth/login', {
    method: 'POST', jar,
    body: { email: 'test@padhlo.dev', password: 'hunter2-hunter2' },
  });
  assert.equal(status, 200);
  assert.ok(!('token' in data));
  assert.notEqual(jar.cookies.get('padhlo_session'), oldSession);
  const oldJar = makeJar();
  oldJar.cookies.set('padhlo_session', oldSession);
  assert.equal((await req('/api/auth/me', { jar: oldJar })).status, 401,
    'rotated-out session must be rejected');
});

test('journey requires auth and round-trips visited roadmaps', async () => {
  assert.equal((await req('/api/journey')).status, 401, 'no token must be rejected');
  assert.equal((await req('/api/journey', { headers: { Authorization: 'Bearer bogus' } })).status, 401, 'bad token must be rejected');
  const empty = await req('/api/journey', { jar });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.data.visited, []);

  const saved = await req('/api/journey', {
    method: 'POST', jar,
    body: { visited: ['web-development', 'ai-ml', 'not-a-skill', 'web-development'] },
  });
  assert.equal(saved.status, 200);
  // Unknown ids are dropped, duplicates removed.
  assert.deepEqual(saved.data.visited, ['web-development', 'ai-ml']);

  assert.equal((await req('/api/journey', {
    method: 'POST', jar, csrf: false, body: { visited: ['ai-ml'] },
  })).status, 403, 'state change without CSRF token must be rejected');
  assert.equal((await req('/api/journey', {
    method: 'POST', jar, headers: { Origin: 'https://evil.example' },
    body: { visited: ['ai-ml'] },
  })).status, 403, 'cross-site write must be rejected');

  const fetched = await req('/api/journey', { jar });
  assert.deepEqual(fetched.data.visited, ['web-development', 'ai-ml']);

  assert.equal((await req('/api/journey', {
    method: 'POST', jar, body: { visited: 'web-development' },
  })).status, 400, 'non-array visited must be rejected');
});

test('me works with the cookie session and logout revokes that session', async () => {
  const me = await req('/api/auth/me', { jar });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.email, 'test@padhlo.dev');

  const secondJar = makeJar();
  await req('/api/auth/login', {
    method: 'POST', jar: secondJar,
    body: { email: 'test@padhlo.dev', password: 'hunter2-hunter2' },
  });
  assert.equal((await req('/api/auth/me', { jar: secondJar })).status, 200);
  const out = await req('/api/auth/logout', { method: 'POST', jar: secondJar });
  assert.equal(out.status, 200);
  assert.equal(out.data.ok, true);
  assert.equal((await req('/api/auth/me', { jar: secondJar })).status, 401,
    'logged-out session must be revoked server-side');
});

test('health endpoints and security headers', async () => {
  const live = await req('/api/health/live');
  assert.equal(live.status, 200);
  assert.equal(live.data.ok, true);
  assert.ok(live.headers.get('x-request-id'), 'missing request id header');
  assert.equal(live.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(live.headers.get('x-frame-options'), 'DENY');
  assert.match(live.headers.get('content-security-policy') || '', /default-src 'self'/);
  const ready = await req('/api/health/ready');
  assert.equal(ready.status, 200);
});

test('quiz attempt saves, lists, and sets the recommendation', async () => {
  assert.equal((await req('/api/quiz-attempts', { method: 'POST', body: {} })).status, 401);
  const bad = await req('/api/quiz-attempts', {
    method: 'POST', jar,
    body: { answers: ['design'], recommendedRoadmapId: 'not-a-roadmap' },
  });
  assert.equal(bad.status, 400);
  const saved = await req('/api/quiz-attempts', {
    method: 'POST', jar,
    body: {
      answers: ['design', 'web', 'logic'],
      recommendedRoadmapId: 'web-development',
      runnerUpIds: ['ui-ux'],
      quizVersion: 1,
    },
  });
  assert.equal(saved.status, 201);
  assert.equal(saved.data.attempt.recommendedRoadmapId, 'web-development');
  const list = await req('/api/quiz-attempts', { jar });
  assert.equal(list.status, 200);
  assert.ok(list.data.attempts.length >= 1);
  assert.equal(list.data.attempts[0].recommendedRoadmapId, 'web-development');
  const dash = await req('/api/dashboard', { jar });
  assert.equal(dash.data.dashboard.recommendedRoadmapId, 'web-development');
  assert.equal(dash.data.dashboard.continueLearning.topicId, 'web-development-basics');
});

test('topic completion is validated, idempotent, and drives dashboard progress', async () => {
  const url = '/api/me/roadmaps/web-development/topics/web-development-basics';
  assert.equal((await req(url, { method: 'PUT', body: { status: 'completed' } })).status, 401);
  assert.equal((await req('/api/me/roadmaps/nope/topics/x', {
    method: 'PUT', jar, body: { status: 'completed' },
  })).status, 404);
  assert.equal((await req('/api/me/roadmaps/web-development/topics/nope', {
    method: 'PUT', jar, body: { status: 'completed' },
  })).status, 404);
  assert.equal((await req(url, {
    method: 'PUT', jar, body: { status: 'done-ish' },
  })).status, 400);

  const done = await req(url, { method: 'PUT', jar, body: { status: 'completed' } });
  assert.equal(done.status, 200);
  assert.equal(done.data.dashboard.totals.completedTopics, 1);
  assert.equal(done.data.dashboard.continueLearning.topicId, 'web-development-frontend-frameworks');

  // Idempotent: completing again does not double-count.
  const again = await req(url, { method: 'PUT', jar, body: { status: 'completed' } });
  assert.equal(again.data.dashboard.totals.completedTopics, 1);
  const web = again.data.dashboard.roadmaps.find((r) => r.roadmapId === 'web-development');
  assert.equal(web.completedTopics, 1);
  assert.equal(web.totalTopics, 3);
  assert.equal(web.percent, 33);
});

test('guest progress merge unions visited/completed and saves the quiz', async () => {
  const merged = await req('/api/me/progress/merge', {
    method: 'POST', jar,
    body: {
      visited: ['ai-ml', 'not-a-skill'],
      completedTopics: [
        { roadmapId: 'ai-ml', topicId: 'ai-ml-python-math-core' },
        { roadmapId: 'ai-ml', topicId: 'bogus-topic' },
      ],
      quiz: {
        answers: ['ai', 'data'],
        recommendedRoadmapId: 'ai-ml',
        runnerUpIds: ['data-science'],
        quizVersion: 1,
      },
    },
  });
  assert.equal(merged.status, 200);
  assert.ok(merged.data.visited.includes('ai-ml'));
  assert.ok(!merged.data.visited.includes('not-a-skill'));
  assert.equal(merged.data.mergedTopics, 1);
  assert.equal(merged.data.dashboard.recommendedRoadmapId, 'ai-ml');
  assert.ok(merged.data.dashboard.completedTopicKeys.includes('ai-ml:ai-ml-python-math-core'));
  // Earlier completion survived the merge (never downgraded).
  assert.ok(merged.data.dashboard.completedTopicKeys.includes('web-development:web-development-basics'));
});

test('forgot/resend responses do not reveal whether an email exists', async () => {
  const existing = await req('/api/auth/forgot-password', {
    method: 'POST', body: { email: 'test@padhlo.dev' },
  });
  const missing = await req('/api/auth/forgot-password', {
    method: 'POST', body: { email: 'missing@padhlo.dev' },
  });
  assert.equal(existing.status, 200);
  assert.deepEqual(
    { status: existing.status, message: existing.data.message },
    { status: missing.status, message: missing.data.message },
  );
  const resendExisting = await req('/api/auth/resend-verification', {
    method: 'POST', body: { email: 'test@padhlo.dev' },
  });
  const resendMissing = await req('/api/auth/resend-verification', {
    method: 'POST', body: { email: 'missing@padhlo.dev' },
  });
  assert.deepEqual(
    { status: resendExisting.status, message: resendExisting.data.message },
    { status: resendMissing.status, message: resendMissing.data.message },
  );
});

test('expired verification token fails and resend invalidates the old link', async () => {
  const userJar = makeJar();
  await req('/api/auth/signup', {
    method: 'POST', jar: userJar,
    body: { name: 'Expiry User', email: 'expiry@padhlo.dev', password: 'expiry-password-1' },
  });
  const oldToken = latestEmailToken('expiry@padhlo.dev', 'verify_email');
  db.getDb().prepare(
    `UPDATE auth_tokens SET expires_at = datetime('now', '-1 hour')
     WHERE user_id = (SELECT id FROM users WHERE email = ?) AND purpose = 'verify_email'`
  ).run('expiry@padhlo.dev');
  assert.equal((await req('/api/auth/verify-email', {
    method: 'POST', body: { token: oldToken },
  })).status, 400, 'expired verification token must fail');

  await req('/api/auth/resend-verification', {
    method: 'POST', body: { email: 'expiry@padhlo.dev' },
  });
  const newToken = latestEmailToken('expiry@padhlo.dev', 'verify_email');
  assert.notEqual(newToken, oldToken);
  assert.equal((await req('/api/auth/verify-email', {
    method: 'POST', body: { token: oldToken },
  })).status, 400, 'old verification link must stay invalid');
  assert.equal((await req('/api/auth/verify-email', {
    method: 'POST', body: { token: newToken },
  })).status, 200);
});

test('profile update, export, and password change rotation/revocation', async () => {
  const updated = await req('/api/me/profile', {
    method: 'PATCH', jar, body: { name: 'Test Explorer Updated' },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.user.name, 'Test Explorer Updated');

  const exported = await req('/api/me/export', { jar });
  assert.equal(exported.status, 200);
  assert.equal(exported.data.profile.email, 'test@padhlo.dev');
  assert.ok(exported.data.quizAttempts.length >= 1);
  assert.ok(exported.data.topicProgress.length >= 1);
  assert.ok(!JSON.stringify(exported.data).includes('password_hash'));

  const otherJar = makeJar();
  await req('/api/auth/login', {
    method: 'POST', jar: otherJar,
    body: { email: 'test@padhlo.dev', password: 'hunter2-hunter2' },
  });
  const oldMainSession = jar.cookies.get('padhlo_session');
  assert.equal((await req('/api/auth/change-password', {
    method: 'POST', jar,
    body: { currentPassword: 'wrong-password', newPassword: 'new-password-123' },
  })).status, 401);
  const changed = await req('/api/auth/change-password', {
    method: 'POST', jar,
    body: { currentPassword: 'hunter2-hunter2', newPassword: 'new-password-123' },
  });
  assert.equal(changed.status, 200);
  assert.notEqual(jar.cookies.get('padhlo_session'), oldMainSession);
  assert.equal((await req('/api/auth/me', { jar: otherJar })).status, 401,
    'password change must revoke other sessions');
  assert.equal((await req('/api/auth/me', { jar })).status, 200,
    'rotated current session must keep working');
});

test('password reset invalidates old links, revokes sessions, and is single-use', async () => {
  await req('/api/auth/forgot-password', {
    method: 'POST', body: { email: 'test@padhlo.dev' },
  });
  const firstToken = latestEmailToken('test@padhlo.dev', 'reset_password');
  await req('/api/auth/forgot-password', {
    method: 'POST', body: { email: 'test@padhlo.dev' },
  });
  const secondToken = latestEmailToken('test@padhlo.dev', 'reset_password');
  assert.notEqual(firstToken, secondToken);
  assert.equal((await req('/api/auth/reset-password', {
    method: 'POST', body: { token: firstToken, password: 'reset-password-123' },
  })).status, 400, 'superseded reset link must fail');

  const reset = await req('/api/auth/reset-password', {
    method: 'POST', body: { token: secondToken, password: 'reset-password-123' },
  });
  assert.equal(reset.status, 200);
  assert.equal((await req('/api/auth/me', { jar })).status, 401,
    'reset must revoke existing sessions');
  assert.equal((await req('/api/auth/reset-password', {
    method: 'POST', body: { token: secondToken, password: 'another-password-123' },
  })).status, 400, 'reset token must be single-use');
  assert.equal((await req('/api/auth/login', {
    method: 'POST', body: { email: 'test@padhlo.dev', password: 'new-password-123' },
  })).status, 401, 'old password must stop working');
  const login = await req('/api/auth/login', {
    method: 'POST', jar,
    body: { email: 'test@padhlo.dev', password: 'reset-password-123' },
  });
  assert.equal(login.status, 200);
});

test('expired session and production Secure cookie flag', async () => {
  const expiringJar = makeJar();
  await req('/api/auth/login', {
    method: 'POST', jar: expiringJar,
    body: { email: 'test@padhlo.dev', password: 'reset-password-123' },
  });
  const { hashToken } = require('../server/auth');
  db.getDb().prepare(
    `UPDATE sessions SET expires_at = datetime('now', '-1 hour') WHERE token_hash = ?`
  ).run(hashToken(decodeURIComponent(expiringJar.cookies.get('padhlo_session'))));
  assert.equal((await req('/api/auth/me', { jar: expiringJar })).status, 401);

  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const prodJar = makeJar();
    const signup = await req('/api/auth/signup', {
      method: 'POST', jar: prodJar,
      body: { name: 'Prod Cookie', email: 'prod-cookie@padhlo.dev', password: 'prod-password-123' },
    });
    const sessionCookie = signup.setCookies.find((c) => c.startsWith('padhlo_session='));
    assert.match(sessionCookie, /Secure/i);
    assert.match(sessionCookie, /HttpOnly/i);
  } finally {
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
  }
});

test('account deletion requires password and cascades user data', async () => {
  const deleteJar = makeJar();
  await req('/api/auth/signup', {
    method: 'POST', jar: deleteJar,
    body: { name: 'Delete Me', email: 'delete@padhlo.dev', password: 'delete-password-1' },
  });
  const userId = (await db.findUserByEmail('delete@padhlo.dev')).id;
  await req('/api/quiz-attempts', {
    method: 'POST', jar: deleteJar,
    body: { answers: ['web'], recommendedRoadmapId: 'web-development', runnerUpIds: [], quizVersion: 1 },
  });
  assert.equal((await req('/api/me', {
    method: 'DELETE', jar: deleteJar, body: { password: 'wrong-password' },
  })).status, 401);
  const deleted = await req('/api/me', {
    method: 'DELETE', jar: deleteJar, body: { password: 'delete-password-1' },
  });
  assert.equal(deleted.status, 200);
  assert.equal(await db.findUserByEmail('delete@padhlo.dev'), undefined);
  for (const table of ['sessions', 'auth_tokens', 'quiz_attempts', 'user_roadmaps', 'topic_progress', 'journey', 'bookmarks']) {
    const row = db.getDb().prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(userId);
    assert.equal(row.n, 0, `${table} rows must cascade on account deletion`);
  }
  assert.equal((await req('/api/auth/login', {
    method: 'POST', body: { email: 'delete@padhlo.dev', password: 'delete-password-1' },
  })).status, 401);
});

test('auth endpoints are rate limited', async () => {
  const limitedApp = createApp({ authRateLimit: { max: 3, windowMs: 60000 } });
  const limitedServer = await new Promise((resolve) => {
    const srv = limitedApp.listen(0, '127.0.0.1', () => resolve(srv));
  });
  try {
    const limitedBase = `http://127.0.0.1:${limitedServer.address().port}`;
    let lastStatus = 0;
    for (let i = 0; i < 4; i += 1) {
      const res = await fetch(`${limitedBase}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'test@padhlo.dev', password: 'wrong-password' }),
      });
      lastStatus = res.status;
      await res.json().catch(() => ({}));
    }
    assert.equal(lastStatus, 429);
  } finally {
    await new Promise((resolve) => limitedServer.close(resolve));
  }
});

test('clean routes, sitemap and robots use the request origin', async () => {
  const roadmap = await fetch(`${base}/roadmaps/web-development`);
  assert.equal(roadmap.status, 200);
  assert.match(await roadmap.text(), /Padhlo/);
  assert.equal((await fetch(`${base}/journey`)).status, 200);
  assert.equal((await fetch(`${base}/roadmaps/not-real`)).status, 404);

  const sitemap = await fetch(`${base}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  const sitemapText = await sitemap.text();
  assert.ok(sitemapText.includes(`${base}/roadmaps/web-development`));
  assert.ok(!sitemapText.includes('/journey'), 'private journey page must not be in sitemap');

  const robots = await fetch(`${base}/robots.txt`);
  const robotsText = await robots.text();
  assert.ok(robotsText.includes(`Sitemap: ${base}/sitemap.xml`));
  assert.ok(robotsText.includes('Disallow: /api/'));
});

test('trusted proxy mode uses forwarded HTTPS origin for email links', async () => {
  const proxyEmail = createEmailService({ transport: 'memory' });
  const proxyApp = createApp({ emailService: proxyEmail, trustProxy: true });
  const proxyServer = await new Promise((resolve) => {
    const srv = proxyApp.listen(0, '127.0.0.1', () => resolve(srv));
  });
  try {
    const proxyBase = `http://127.0.0.1:${proxyServer.address().port}`;
    const res = await fetch(`${proxyBase}/api/auth/signup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'padhlo-free.example',
        Host: 'padhlo-free.example',
      },
      body: JSON.stringify({
        name: 'Proxy User', email: 'proxy@padhlo.dev', password: 'proxy-password-1',
      }),
    });
    assert.equal(res.status, 201);
    await res.json();
    const message = proxyEmail.outbox.find((m) => m.to === 'proxy@padhlo.dev');
    assert.ok(message.text.includes('https://padhlo-free.example/?page=verify-email&token='),
      `email link did not use forwarded HTTPS origin: ${message.text}`);
  } finally {
    await new Promise((resolve) => proxyServer.close(resolve));
  }
});

test('SQLite backup and restore scripts round-trip a database', async () => {
  const { backupDatabase } = require('../scripts/backup-db');
  const { restoreDatabase } = require('../scripts/restore-db');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'padhlo-backup-test-'));
  try {
    const source = path.join(dir, 'source.db');
    const backup = path.join(dir, 'backup.db');
    const restored = path.join(dir, 'restored.db');
    const { DatabaseSync } = require('node:sqlite');
    const seed = new DatabaseSync(source);
    seed.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO users (name) VALUES ('Sky');");
    seed.close();

    backupDatabase(source, backup);
    assert.throws(() => restoreDatabase(backup, restored), /--force/);
    const result = restoreDatabase(backup, restored, { force: true });
    assert.equal(result.target, restored);
    const check = new DatabaseSync(restored, { readOnly: true });
    assert.equal(check.prepare('SELECT name FROM users').get().name, 'Sky');
    check.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('feedback accepts guest and logged-in reports, validates, and exports linked reports', async () => {
  const guest = await req('/api/feedback', {
    method: 'POST',
    body: {
      type: 'broken_link',
      message: 'This resource link looks outdated.',
      pageUrl: 'https://evil.example/roadmaps/web-development?x=1',
      roadmapId: 'web-development',
      resourceId: 'web-development-youtube-codewithharry-hindi',
    },
  });
  assert.equal(guest.status, 201);
  assert.equal(guest.data.feedback.status, 'open');
  const stored = db.getDb().prepare('SELECT * FROM feedback_reports WHERE id = ?').get(guest.data.feedback.id);
  assert.equal(stored.user_id, null);
  assert.equal(stored.page_url, '/roadmaps/web-development?x=1', 'host must not be stored');

  for (const body of [
    { type: 'spam', message: 'valid message' },
    { type: 'bug', message: 'x' },
    { type: 'bug', message: 'valid message', roadmapId: 'nope' },
    { type: 'bug', message: 'valid message', resourceId: 'nope' },
    { type: 'bug', message: 'valid message', pageUrl: 'javascript:alert(1)' },
  ]) {
    assert.equal((await req('/api/feedback', { method: 'POST', body })).status, 400);
  }
  const crossSite = await req('/api/feedback', {
    method: 'POST',
    headers: { Origin: 'https://evil.example' },
    body: { type: 'bug', message: 'cross-site report' },
  });
  assert.equal(crossSite.status, 403);

  const jar = makeJar();
  assert.equal((await req('/api/auth/signup', {
    method: 'POST', jar,
    body: { name: 'Feedback User', email: 'feedback@padhlo.dev', password: 'feedback-password-1' },
  })).status, 201);
  const linked = await req('/api/feedback', {
    method: 'POST', jar,
    body: { type: 'content', message: 'Please clarify this topic outcome.', roadmapId: 'ai-ml' },
  });
  assert.equal(linked.status, 201);
  const exported = await req('/api/me/export', { jar });
  assert.ok(exported.data.feedbackReports.some((r) => r.id === linked.data.feedback.id));
});

test('feedback endpoint is rate limited', async () => {
  const limitedApp = createApp({ feedbackRateLimit: { max: 2, windowMs: 60000 } });
  const limitedServer = await new Promise((resolve) => {
    const srv = limitedApp.listen(0, '127.0.0.1', () => resolve(srv));
  });
  try {
    const limitedBase = `http://127.0.0.1:${limitedServer.address().port}`;
    let lastStatus = 0;
    for (let i = 0; i < 3; i += 1) {
      const res = await fetch(`${limitedBase}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'other', message: 'rate limit check' }),
      });
      lastStatus = res.status;
      await res.json().catch(() => ({}));
    }
    assert.equal(lastStatus, 429);
  } finally {
    await new Promise((resolve) => limitedServer.close(resolve));
  }
});

test('bookmarks save, merge guest items, list and remove with auth and CSRF', async () => {
  const jar = makeJar();
  assert.equal((await req('/api/auth/signup', {
    method: 'POST', jar,
    body: { name: 'Bookmark User', email: 'bookmark@padhlo.dev', password: 'bookmark-password-1' },
  })).status, 201);

  assert.equal((await req('/api/me/bookmarks')).status, 401);
  assert.equal((await req('/api/me/bookmarks', {
    method: 'POST', jar, csrf: false, body: { resourceId: 'roadmap:web-development' },
  })).status, 403);
  assert.equal((await req('/api/me/bookmarks', {
    method: 'POST', jar, body: { resourceId: 'not-a-resource' },
  })).status, 400);

  const saved = await req('/api/me/bookmarks', {
    method: 'POST', jar, body: { resourceId: 'roadmap:web-development' },
  });
  assert.equal(saved.status, 201);
  assert.deepEqual(saved.data.bookmarks.map((b) => b.resourceId), ['roadmap:web-development']);

  const merged = await req('/api/me/progress/merge', {
    method: 'POST', jar,
    body: {
      visited: [], completedTopics: [], quiz: null,
      bookmarks: [
        'roadmap:web-development',
        'web-development-youtube-codewithharry-hindi',
        'bogus-bookmark',
      ],
    },
  });
  assert.equal(merged.status, 200);
  assert.deepEqual(
    merged.data.bookmarks.map((b) => b.resourceId).sort(),
    ['roadmap:web-development', 'web-development-youtube-codewithharry-hindi']
  );

  const listed = await req('/api/me/bookmarks', { jar });
  assert.equal(listed.data.bookmarks.length, 2);
  const removed = await req('/api/me/bookmarks/roadmap%3Aweb-development', {
    method: 'DELETE', jar,
  });
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.data.bookmarks.map((b) => b.resourceId),
    ['web-development-youtube-codewithharry-hindi']);
});

test('QA: static allowlist blocks repo internals and API responses are no-store', async () => {
  for (const pathName of [
    '/package.json', '/package-lock.json', '/render.yaml', '/README.md',
    '/scripts/backup-db.js', '/docs/BETA_CHECKLIST.md', '/backups/padhlo.db',
    '/tests/api.test.js', '/.env.example', '/.github/workflows/ci.yml',
  ]) {
    assert.equal((await req(pathName)).status, 404, `${pathName} must not be public`);
  }
  for (const pathName of ['/style.css', '/script.js', '/data.js', '/favicon.svg', '/site.webmanifest']) {
    assert.equal((await fetch(base + pathName)).status, 200, `${pathName} must stay public`);
  }
  const live = await req('/api/health/live');
  assert.equal(live.headers.get('cache-control'), 'no-store');
  assert.match(live.headers.get('content-security-policy') || '', /script-src 'self'(;|$)/);
  assert.doesNotMatch(live.headers.get('content-security-policy') || '', /script-src[^;]*unsafe-inline/);
});

test('QA: feedback strips account-action tokens from stored page URL', async () => {
  const report = await req('/api/feedback', {
    method: 'POST',
    body: {
      type: 'bug',
      message: 'Reset page looked broken.',
      pageUrl: '/reset-password?token=super-secret-token&x=1',
    },
  });
  assert.equal(report.status, 201);
  const stored = db.getDb().prepare('SELECT page_url FROM feedback_reports WHERE id = ?')
    .get(report.data.feedback.id);
  assert.equal(stored.page_url, '/reset-password?x=1');
  assert.ok(!stored.page_url.includes('super-secret-token'));
});

test('QA: invalid guest merge quiz does not partially mutate progress', async () => {
  const mergeJar = makeJar();
  assert.equal((await req('/api/auth/signup', {
    method: 'POST', jar: mergeJar,
    body: { name: 'Merge QA', email: 'merge-qa@padhlo.dev', password: 'merge-qa-password-1' },
  })).status, 201);
  const rejected = await req('/api/me/progress/merge', {
    method: 'POST', jar: mergeJar,
    body: {
      visited: ['web-development'],
      completedTopics: [{ roadmapId: 'web-development', topicId: 'web-development-basics' }],
      quiz: { answers: ['web'], recommendedRoadmapId: 'not-a-roadmap' },
      bookmarks: ['roadmap:web-development'],
    },
  });
  assert.equal(rejected.status, 400);
  const journey = await req('/api/journey', { jar: mergeJar });
  assert.deepEqual(journey.data.visited, []);
  const dashboard = await req('/api/dashboard', { jar: mergeJar });
  assert.equal(dashboard.data.dashboard.totals.completedTopics, 0);
  assert.deepEqual(dashboard.data.dashboard.bookmarks, []);
});

test('QA: malformed and oversized JSON return client errors, not 500', async () => {
  const malformed = await fetch(`${base}/api/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{not-json',
  });
  assert.equal(malformed.status, 400);
  await malformed.json();
  const oversized = await fetch(`${base}/api/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'bug', message: 'x'.repeat(70000) }),
  });
  assert.equal(oversized.status, 413);
  await oversized.json();
});

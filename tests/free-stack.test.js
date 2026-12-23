/**
 * Free-stack readiness tests: Neon PostgreSQL configuration, Brevo email
 * transport (mocked — no real delivery), Render blueprint, optional Sentry,
 * and PostgreSQL backup/restore guards. No network or paid service is used.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  resolveDatabaseConfig,
  validateDatabaseConfig,
  buildPostgresPoolConfig,
  POSTGRES_MIGRATIONS,
} = require('../server/db');
const {
  createEmailService,
  resolveEmailConfig,
  validateEmailConfig,
} = require('../server/email');
const { createErrorReporter, parseSentryDsn } = require('../server/observability');
const { backupPostgres } = require('../scripts/backup-postgres');
const { restorePostgres } = require('../scripts/restore-postgres');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('database config selects PostgreSQL from DATABASE_URL and SQLite locally', () => {
  assert.equal(resolveDatabaseConfig({}).driver, 'sqlite');
  assert.equal(resolveDatabaseConfig({
    DATABASE_URL: 'postgresql://user:pass@host/db?sslmode=require',
  }).driver, 'postgres');
  assert.equal(resolveDatabaseConfig({
    PADHLO_DB_DRIVER: 'sqlite',
    DATABASE_URL: 'postgresql://user:pass@host/db',
  }).driver, 'sqlite');
  assert.throws(
    () => resolveDatabaseConfig({ PADHLO_DB_DRIVER: 'mysql' }),
    /sqlite or postgres/
  );
});

test('production refuses SQLite/ephemeral storage without explicit override', () => {
  assert.throws(
    () => validateDatabaseConfig(
      resolveDatabaseConfig({}),
      { NODE_ENV: 'production' }
    ),
    /Refusing SQLite in production/
  );
  assert.doesNotThrow(() => validateDatabaseConfig(
    resolveDatabaseConfig({ PADHLO_ALLOW_SQLITE_IN_PRODUCTION: '1' }),
    { NODE_ENV: 'production' }
  ));
  assert.doesNotThrow(() => validateDatabaseConfig(
    resolveDatabaseConfig({
      DATABASE_URL: 'postgresql://user:pass@host/db?sslmode=require',
    }),
    { NODE_ENV: 'production' }
  ));
  assert.throws(
    () => validateDatabaseConfig(
      resolveDatabaseConfig({ PADHLO_DB_DRIVER: 'postgres' }),
      { NODE_ENV: 'production' }
    ),
    /DATABASE_URL is required/
  );
});

test('Neon pool config uses TLS verification and a small free-tier pool', () => {
  const neon = buildPostgresPoolConfig(
    {},
    'postgresql://user:pass@ep-example.neon.tech/padhlo?sslmode=require'
  );
  assert.deepEqual(neon.ssl, { rejectUnauthorized: true });
  assert.equal(neon.max, 5);
  assert.equal(neon.application_name, 'padhlo');

  const local = buildPostgresPoolConfig(
    {},
    'postgresql://user:pass@localhost:5432/padhlo_test'
  );
  assert.equal(local.ssl, false);
});

test('PostgreSQL migrations are versioned and cover every current table', () => {
  assert.deepEqual(
    POSTGRES_MIGRATIONS.map((migration) => migration.version),
    [1, 2, 3]
  );
  const sql = POSTGRES_MIGRATIONS.map((migration) => migration.sql).join('\n');
  for (const table of [
    'users', 'journey', 'quiz_attempts', 'user_roadmaps', 'topic_progress',
    'sessions', 'auth_tokens', 'bookmarks', 'feedback_reports',
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `missing ${table}`);
  }
  assert.ok(sql.includes('ON DELETE CASCADE'));
  assert.ok(sql.includes('CREATE INDEX IF NOT EXISTS'));
});

test('Brevo config fails fast when selected without secret or sender', () => {
  assert.throws(
    () => validateEmailConfig(resolveEmailConfig({}, { EMAIL_TRANSPORT: 'brevo' }), {}),
    /BREVO_API_KEY is required/
  );
  assert.throws(
    () => validateEmailConfig(
      resolveEmailConfig({}, { EMAIL_TRANSPORT: 'brevo', BREVO_API_KEY: 'test-key' }),
      {}
    ),
    /EMAIL_FROM must be a valid/
  );
  assert.throws(
    () => validateEmailConfig(
      resolveEmailConfig({}, { EMAIL_TRANSPORT: 'memory' }),
      { NODE_ENV: 'production' }
    ),
    /not allowed in production/
  );
});

test('Brevo transport posts the expected payload without exposing the key', async () => {
  let request;
  const service = createEmailService({
    transport: 'brevo',
    apiKey: 'test-api-key',
    from: 'padhlo@example.com',
    fromName: 'Padhlo',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return {
        ok: true,
        status: 201,
        json: async () => ({ messageId: 'mock-message-id' }),
      };
    },
  });
  const result = await service.send({
    to: 'student@example.com',
    subject: 'Verify your Padhlo email',
    text: 'Verify: https://example.com/?token=secret-token',
    purpose: 'verify_email',
  });
  assert.equal(result.queued, true);
  assert.equal(result.delivered, false, 'provider acceptance is not inbox delivery');
  assert.equal(result.providerMessageId, 'mock-message-id');
  assert.equal(request.url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(request.options.headers['api-key'], 'test-api-key');
  const body = JSON.parse(request.options.body);
  assert.deepEqual(body.sender, { email: 'padhlo@example.com', name: 'Padhlo' });
  assert.deepEqual(body.to, [{ email: 'student@example.com' }]);
  assert.equal(body.subject, 'Verify your Padhlo email');
  assert.ok(body.textContent.includes('secret-token'));
  assert.equal(service.config.apiKey, undefined, 'service must not expose its API key');
});

test('Brevo transport handles provider rejection and timeout safely', async () => {
  const rejected = createEmailService({
    transport: 'brevo',
    apiKey: 'test-api-key',
    from: 'padhlo@example.com',
    fetchImpl: async () => ({
      ok: false,
      status: 400,
      json: async () => ({ message: 'sender not verified' }),
    }),
  });
  assert.deepEqual(
    await rejected.send({
      to: 'student@example.com', subject: 'x', text: 'token=secret', purpose: 'reset_password',
    }),
    {
      queued: false,
      delivered: false,
      transport: 'brevo',
      reason: 'provider_rejected',
      status: 400,
    }
  );

  const timedOut = createEmailService({
    transport: 'brevo',
    apiKey: 'test-api-key',
    from: 'padhlo@example.com',
    timeoutMs: 1000,
    fetchImpl: async (url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    }),
  });
  // Shorten the wait by aborting through the service timeout path.
  const result = await timedOut.send({
    to: 'student@example.com', subject: 'x', text: 'token=secret', purpose: 'reset_password',
  });
  assert.equal(result.queued, false);
  assert.equal(result.reason, 'timeout');
});

test('Render blueprint is free-tier and secret-safe', () => {
  const render = read('render.yaml');
  for (const text of [
    'plan: free',
    'runtime: node',
    'buildCommand: npm ci',
    'startCommand: npm run migrate && npm start',
    'healthCheckPath: /api/health/ready',
    'autoDeploy: false',
    'key: DATABASE_URL',
    'key: BREVO_API_KEY',
    'key: EMAIL_FROM',
    'key: APP_BASE_URL',
    'value: brevo',
  ]) {
    assert.ok(render.includes(text), `render.yaml missing ${text}`);
  }
  assert.ok((render.match(/sync: false/g) || []).length >= 4);
  assert.ok(!/postgresql:\/\/[^<\s]+:[^<\s]+@/.test(render), 'render.yaml contains a database secret');
  assert.ok(!render.includes('plan: starter'), 'render.yaml must stay on the free plan');
});

test('env example documents the free stack without real secrets', () => {
  const env = read('.env.example');
  for (const text of [
    'FREE-ONLY RULE', 'DATABASE_URL', 'TEST_DATABASE_URL', 'EMAIL_TRANSPORT',
    'BREVO_API_KEY', 'EMAIL_FROM', 'APP_BASE_URL', 'SENTRY_DSN',
    'PADHLO_ALLOW_SQLITE_IN_PRODUCTION',
  ]) {
    assert.ok(env.includes(text), `.env.example missing ${text}`);
  }
  assert.ok(!/^BREVO_API_KEY=\S+/m.test(env));
  assert.ok(!/^DATABASE_URL=postgresql:\/\/\S+:\S+@/m.test(env));
});

test('Sentry reporter is disabled without a DSN and sanitizes its payload', async () => {
  assert.equal(createErrorReporter({ dsn: '' }).enabled, false);
  assert.throws(() => parseSentryDsn('not-a-url'), /not a valid URL/);

  let request;
  const reporter = createErrorReporter({
    dsn: 'https://publickey@o0.ingest.sentry.io/12345',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 200 };
    },
  });
  const result = await reporter.captureException(new Error('boom'), {
    requestId: '12345678-1234-1234-1234-123456789abc',
    method: 'POST',
    path: '/api/auth/login',
  });
  assert.equal(result.sent, true);
  assert.ok(request.url.endsWith('/api/12345/envelope/'));
  assert.ok(request.options.body.includes('boom'));
  assert.ok(!request.options.body.includes('password'));
  assert.ok(!request.options.body.includes('padhlo_session'));
});

test('PostgreSQL backup/restore scripts require URL and explicit force', () => {
  assert.throws(() => backupPostgres('/tmp/padhlo.dump', {}), /DATABASE_URL is required/);
  assert.throws(
    () => restorePostgres('/tmp/padhlo.dump', {}, { DATABASE_URL: 'postgresql://x/y' }),
    /without --force/
  );
  assert.throws(
    () => restorePostgres('/tmp/padhlo.dump', { force: true }, {}),
    /DATABASE_URL is required/
  );
});

test('QA: production origin guard prevents reset-link host poisoning', () => {
  const { validateConfiguredOrigin } = require('../server/server');
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    APP_BASE_URL: process.env.APP_BASE_URL,
    PADHLO_APP_ORIGIN: process.env.PADHLO_APP_ORIGIN,
  };
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.APP_BASE_URL;
    delete process.env.PADHLO_APP_ORIGIN;
    assert.throws(() => validateConfiguredOrigin(), /APP_BASE_URL must be set/);
    assert.throws(() => validateConfiguredOrigin('http://padhlo.example'), /must use HTTPS/);
    assert.throws(() => validateConfiguredOrigin('https://padhlo.example/path'), /without credentials, path/);
    assert.equal(validateConfiguredOrigin('https://padhlo.example/'), 'https://padhlo.example');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('QA: error sanitizer removes emails, URLs and token values', () => {
  const { sanitizeErrorMessage } = require('../server/observability');
  const sanitized = sanitizeErrorMessage(new Error(
    'failed for student@example.com at https://example.com/reset?token=abc token=xyz'
  ));
  assert.ok(!sanitized.includes('student@example.com'));
  assert.ok(!sanitized.includes('example.com/reset'));
  assert.ok(!sanitized.includes('xyz'));
  assert.ok(sanitized.includes('[email]'));
});

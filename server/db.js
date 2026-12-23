'use strict';

/**
 * Padhlo database layer.
 *
 * Production (Render Free + Neon Free): PostgreSQL through DATABASE_URL.
 * Local development/tests: SQLite through Node's built-in node:sqlite.
 *
 * Production refuses SQLite/ephemeral storage unless the operator explicitly
 * sets PADHLO_ALLOW_SQLITE_IN_PRODUCTION=1 for a documented non-production
 * reason. Render Free has no persistent disk, so SQLite there would lose
 * accounts and progress on restart/redeploy.
 *
 * All public functions are async so both adapters share one API.
 */

const fs = require('node:fs');
const { sanitizeErrorMessage } = require('./observability');
const path = require('node:path');

const DB_PATH = process.env.PADHLO_DB
  || path.join(__dirname, '..', 'data', 'padhlo.db');

const POSTGRES_MIGRATIONS = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id BIGSERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        email_verified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS journey (
        user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        visited_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS quiz_attempts (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        answers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        recommended_roadmap_id TEXT NOT NULL,
        runner_up_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        quiz_version INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS user_roadmaps (
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        roadmap_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active'
          CHECK (status IN ('active', 'paused', 'completed')),
        is_recommended BOOLEAN NOT NULL DEFAULT FALSE,
        started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, roadmap_id)
      );
      CREATE TABLE IF NOT EXISTS topic_progress (
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        roadmap_id TEXT NOT NULL,
        topic_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'not_started'
          CHECK (status IN ('not_started', 'in_progress', 'completed')),
        completed_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, roadmap_id, topic_id)
      );
      CREATE TABLE IF NOT EXISTS sessions (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        csrf_token_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ
      );
      CREATE TABLE IF NOT EXISTS auth_tokens (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS bookmarks (
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        resource_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, resource_id)
      );
    `,
  },
  {
    version: 2,
    name: 'indexes',
    sql: `
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
      CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_purpose
        ON auth_tokens(user_id, purpose);
      CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires_at ON auth_tokens(expires_at);
      CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_created
        ON quiz_attempts(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_user_roadmaps_user_recommended
        ON user_roadmaps(user_id, is_recommended);
      CREATE INDEX IF NOT EXISTS idx_topic_progress_user
        ON topic_progress(user_id, roadmap_id);
      CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id);
    `,
  },
  {
    version: 3,
    name: 'feedback_reports',
    sql: `
      CREATE TABLE IF NOT EXISTS feedback_reports (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
        type TEXT NOT NULL CHECK (type IN ('broken_link', 'content', 'bug', 'other')),
        page_url TEXT,
        roadmap_id TEXT,
        resource_id TEXT,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open'
          CHECK (status IN ('open', 'resolved', 'rejected')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_feedback_reports_user
        ON feedback_reports(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_feedback_reports_status
        ON feedback_reports(status, created_at DESC);
    `,
  },
];

let sqliteDb = null;
let pgPool = null;
let initPromise = null;
let activeConfig = null;

function resolveDatabaseConfig(env = process.env) {
  const explicitDriver = (env.PADHLO_DB_DRIVER || '').trim().toLowerCase();
  if (explicitDriver && !['sqlite', 'postgres', 'postgresql'].includes(explicitDriver)) {
    throw new Error('PADHLO_DB_DRIVER must be sqlite or postgres');
  }
  const connectionString = (env.DATABASE_URL || '').trim();
  const driver = explicitDriver
    ? (explicitDriver === 'postgresql' ? 'postgres' : explicitDriver)
    : (connectionString ? 'postgres' : 'sqlite');
  return {
    driver,
    connectionString,
    sqlitePath: env.PADHLO_DB || DB_PATH,
    allowSqliteInProduction: env.PADHLO_ALLOW_SQLITE_IN_PRODUCTION === '1',
  };
}

function validateDatabaseConfig(config = resolveDatabaseConfig(), env = process.env) {
  if (config.driver === 'postgres') {
    if (!config.connectionString) {
      throw new Error('DATABASE_URL is required when PADHLO_DB_DRIVER=postgres');
    }
    let parsed;
    try {
      parsed = new URL(config.connectionString);
    } catch {
      throw new Error('DATABASE_URL is not a valid URL');
    }
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
      throw new Error('DATABASE_URL must use postgres:// or postgresql://');
    }
  }
  if (env.NODE_ENV === 'production'
      && config.driver === 'sqlite'
      && !config.allowSqliteInProduction) {
    throw new Error(
      'Refusing SQLite in production: set DATABASE_URL to Neon PostgreSQL, '
      + 'or set PADHLO_ALLOW_SQLITE_IN_PRODUCTION=1 only for a documented '
      + 'non-production override'
    );
  }
  return config;
}

function buildPostgresPoolConfig(env = process.env, connectionString = env.DATABASE_URL) {
  if (!connectionString) throw new Error('DATABASE_URL is required for PostgreSQL');
  const parsed = new URL(connectionString);
  const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  let ssl;
  if (sslMode === 'disable' || (!sslMode && isLocal)) {
    ssl = false;
  } else {
    // Neon requires TLS. Verify the certificate by default; the explicit
    // opt-out exists only for diagnosing a provider/certificate problem.
    ssl = {
      rejectUnauthorized: env.PADHLO_DB_SSL_REJECT_UNAUTHORIZED !== '0',
    };
  }
  const max = Math.min(10, Math.max(1, Number(env.PADHLO_DB_POOL_MAX || 5) || 5));
  return {
    connectionString,
    ssl,
    max,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
    query_timeout: 15000,
    application_name: 'padhlo',
  };
}

function ensureSqlite(config) {
  if (sqliteDb) return sqliteDb;
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(config.sqlitePath), { recursive: true });
  sqliteDb = new DatabaseSync(config.sqlitePath);
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      email_verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS journey (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      visited_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      answers_json TEXT NOT NULL DEFAULT '[]',
      recommended_roadmap_id TEXT NOT NULL,
      runner_up_json TEXT NOT NULL DEFAULT '[]',
      quiz_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS user_roadmaps (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      roadmap_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      is_recommended INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, roadmap_id)
    );
    CREATE TABLE IF NOT EXISTS topic_progress (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      roadmap_id TEXT NOT NULL,
      topic_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'not_started',
      completed_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, roadmap_id, topic_id)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      csrf_token_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS auth_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_purpose
      ON auth_tokens(user_id, purpose);
    CREATE TABLE IF NOT EXISTS bookmarks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      resource_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, resource_id)
    );
    CREATE TABLE IF NOT EXISTS feedback_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      type TEXT NOT NULL CHECK (type IN ('broken_link', 'content', 'bug', 'other')),
      page_url TEXT,
      roadmap_id TEXT,
      resource_id TEXT,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'resolved', 'rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_reports_user
      ON feedback_reports(user_id, created_at DESC);
  `);
  const userColumns = new Set(
    sqliteDb.prepare('PRAGMA table_info(users)').all().map((c) => c.name)
  );
  if (!userColumns.has('email_verified_at')) {
    sqliteDb.exec('ALTER TABLE users ADD COLUMN email_verified_at TEXT');
  }
  if (!userColumns.has('updated_at')) {
    sqliteDb.exec("ALTER TABLE users ADD COLUMN updated_at TEXT NOT NULL DEFAULT (datetime('now'))");
  }
  const insertMigration = sqliteDb.prepare(
    'INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)'
  );
  for (const migration of POSTGRES_MIGRATIONS) {
    insertMigration.run(migration.version, migration.name);
  }
  return sqliteDb;
}

async function initPostgres(config) {
  if (!pgPool) {
    const { Pool } = require('pg');
    pgPool = new Pool(buildPostgresPoolConfig(process.env, config.connectionString));
    pgPool.on('error', (error) => {
      if (process.env.NODE_ENV !== 'test' && process.env.PADHLO_LOG !== '0') {
        // eslint-disable-next-line no-console
        console.error(JSON.stringify({
          level: 'error',
          msg: 'postgres_pool_error',
          error: sanitizeErrorMessage(error),
        }));
      }
    });
  }
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [20261223]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    const applied = new Set(
      (await client.query('SELECT version FROM schema_migrations')).rows
        .map((row) => Number(row.version))
    );
    for (const migration of POSTGRES_MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      await client.query(migration.sql);
      await client.query(
        'INSERT INTO schema_migrations (version, name) VALUES ($1, $2)',
        [migration.version, migration.name]
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function initDb() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    activeConfig = validateDatabaseConfig(resolveDatabaseConfig());
    if (activeConfig.driver === 'postgres') await initPostgres(activeConfig);
    else ensureSqlite(activeConfig);
    return getDatabaseInfo();
  })();
  try {
    return await initPromise;
  } catch (error) {
    initPromise = null;
    if (pgPool) {
      const pool = pgPool;
      pgPool = null;
      await pool.end().catch(() => {});
    }
    throw error;
  }
}

async function migrate() {
  const info = await initDb();
  const rows = await all('SELECT version, name FROM schema_migrations ORDER BY version');
  return { ...info, migrations: rows };
}

function getDatabaseInfo() {
  const config = activeConfig || resolveDatabaseConfig();
  return {
    driver: config.driver,
    // Never expose DATABASE_URL or credentials.
    sqlitePath: config.driver === 'sqlite' ? config.sqlitePath : null,
  };
}

function getDb() {
  const config = activeConfig || resolveDatabaseConfig();
  if (config.driver !== 'sqlite') {
    throw new Error('getDb() is only available for the local SQLite adapter');
  }
  return ensureSqlite(config);
}

async function closeDb() {
  initPromise = null;
  activeConfig = null;
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
  if (pgPool) {
    const pool = pgPool;
    pgPool = null;
    await pool.end();
  }
}

function toPostgresSql(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

function normalizeParam(value, driver) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean') return driver === 'sqlite' ? (value ? 1 : 0) : value;
  if (value !== null && typeof value === 'object') return JSON.stringify(value);
  return value;
}

function normalizeValue(value) {
  if (value instanceof Date) return value.toISOString();
  return value;
}

function normalizeRow(row) {
  if (!row || typeof row !== 'object') return row;
  const normalized = {};
  for (const [key, value] of Object.entries(row)) {
    let next = normalizeValue(value);
    if ((key === 'id' || key === 'user_id')
        && typeof next === 'string' && /^\d+$/.test(next)) {
      const asNumber = Number(next);
      if (Number.isSafeInteger(asNumber)) next = asNumber;
    }
    normalized[key] = next;
  }
  return normalized;
}

function makeExecutor(client = null) {
  const driver = (activeConfig || resolveDatabaseConfig()).driver;
  async function query(sql, params = []) {
    await initDb();
    const normalizedParams = params.map((value) => normalizeParam(value, driver));
    if (driver === 'postgres') {
      const runner = client || pgPool;
      const result = await runner.query(toPostgresSql(sql), normalizedParams);
      return {
        rows: result.rows.map(normalizeRow),
        rowCount: result.rowCount || 0,
      };
    }
    const database = ensureSqlite(activeConfig);
    const statement = database.prepare(sql);
    if (/^\s*(SELECT|WITH|PRAGMA)/i.test(sql)) {
      return { rows: statement.all(...normalizedParams).map(normalizeRow), rowCount: 0 };
    }
    const result = statement.run(...normalizedParams);
    return {
      rows: [],
      rowCount: Number(result.changes || 0),
      lastInsertRowid: Number(result.lastInsertRowid),
    };
  }
  return {
    driver,
    query,
    async get(sql, params = []) {
      const { rows } = await query(sql, params);
      return rows[0];
    },
    async all(sql, params = []) {
      return (await query(sql, params)).rows;
    },
    async run(sql, params = []) {
      const result = await query(sql, params);
      return {
        changes: result.rowCount,
        lastInsertRowid: result.lastInsertRowid,
      };
    },
    async insert(sql, params = []) {
      if (driver === 'postgres') {
        const { rows } = await query(`${sql} RETURNING id`, params);
        return rows[0]?.id;
      }
      const result = await query(sql, params);
      return result.lastInsertRowid;
    },
  };
}

async function query(sql, params = []) {
  return makeExecutor().query(sql, params);
}
async function get(sql, params = []) {
  return makeExecutor().get(sql, params);
}
async function all(sql, params = []) {
  return makeExecutor().all(sql, params);
}
async function run(sql, params = []) {
  return makeExecutor().run(sql, params);
}

let sqliteTransactionQueue = Promise.resolve();

async function withTransaction(callback) {
  await initDb();
  const driver = activeConfig.driver;
  if (driver === 'sqlite') {
    // node:sqlite is one shared connection. Serialize transactions so an
    // awaited callback cannot interleave another request's statements into
    // the same BEGIN/COMMIT block.
    const runTransaction = async () => {
      const database = ensureSqlite(activeConfig);
      database.exec('BEGIN IMMEDIATE');
      try {
        const result = await callback(makeExecutor());
        database.exec('COMMIT');
        return result;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    };
    const queued = sqliteTransactionQueue.then(runTransaction, runTransaction);
    sqliteTransactionQueue = queued.catch(() => {});
    return queued;
  }
  if (driver === 'postgres') {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const result = await callback(makeExecutor(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  throw new Error(`Unsupported database driver: ${driver}`);
}

function nowIso() {
  return new Date().toISOString();
}

function isoDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  // SQLite datetime('now') is UTC without a timezone marker.
  const parsed = Date.parse(text.includes('T') ? text : `${text.replace(' ', 'T')}Z`);
  return Number.isNaN(parsed) ? text : new Date(parsed).toISOString();
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: Boolean(row.email_verified_at),
    emailVerifiedAt: isoDate(row.email_verified_at),
    createdAt: isoDate(row.created_at),
  };
}

async function createUser({ name, email, passwordHash }) {
  const tx = makeExecutor();
  const id = await tx.insert(
    'INSERT INTO users (name, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    [name, email, passwordHash, nowIso(), nowIso()]
  );
  return findUserById(id);
}

async function findUserByEmail(email) {
  return get('SELECT * FROM users WHERE email = ?', [email]);
}

async function findUserById(id) {
  return publicUser(await get(
    'SELECT id, name, email, email_verified_at, created_at FROM users WHERE id = ?',
    [id]
  ));
}

async function findUserAuthById(id) {
  return get('SELECT * FROM users WHERE id = ?', [id]);
}

async function updateUserName(id, name) {
  await run('UPDATE users SET name = ?, updated_at = ? WHERE id = ?', [name, nowIso(), id]);
  return findUserById(id);
}

async function updateUserPassword(id, passwordHash) {
  await run(
    'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
    [passwordHash, nowIso(), id]
  );
}

async function markEmailVerified(id) {
  const now = nowIso();
  await run(
    `UPDATE users
     SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ?
     WHERE id = ?`,
    [now, now, id]
  );
  return findUserById(id);
}

async function deleteUser(id) {
  const result = await run('DELETE FROM users WHERE id = ?', [id]);
  return result.changes > 0;
}

async function createSession({ userId, tokenHash, csrfTokenHash, expiresAt }) {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  await run(
    'DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)',
    [nowIso(), cutoff]
  );
  return makeExecutor().insert(
    `INSERT INTO sessions (user_id, token_hash, csrf_token_hash, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, tokenHash, csrfTokenHash, nowIso(), expiresAt]
  );
}

async function findSessionByTokenHash(tokenHash) {
  const row = await get('SELECT * FROM sessions WHERE token_hash = ?', [tokenHash]);
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    csrfTokenHash: row.csrf_token_hash,
    createdAt: isoDate(row.created_at),
    expiresAt: isoDate(row.expires_at),
    revokedAt: isoDate(row.revoked_at),
  };
}

async function revokeSessionByTokenHash(tokenHash) {
  await run(
    'UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE token_hash = ?',
    [nowIso(), tokenHash]
  );
}

async function revokeAllSessions(userId) {
  await run(
    'UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?',
    [nowIso(), userId]
  );
}

async function createAuthToken({ userId, purpose, tokenHash, expiresAt }) {
  return withTransaction(async (tx) => {
    const now = nowIso();
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    await tx.run(
      'DELETE FROM auth_tokens WHERE expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)',
      [now, cutoff]
    );
    await tx.run(
      `UPDATE auth_tokens SET used_at = ?
       WHERE user_id = ? AND purpose = ? AND used_at IS NULL`,
      [now, userId, purpose]
    );
    return tx.insert(
      `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [userId, purpose, tokenHash, expiresAt, now]
    );
  });
}

async function findAuthToken(tokenHash, purpose) {
  const row = await get(
    'SELECT * FROM auth_tokens WHERE token_hash = ? AND purpose = ?',
    [tokenHash, purpose]
  );
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    purpose: row.purpose,
    tokenHash: row.token_hash,
    expiresAt: isoDate(row.expires_at),
    usedAt: isoDate(row.used_at),
    createdAt: isoDate(row.created_at),
  };
}

async function consumeAuthToken(id) {
  const result = await run(
    'UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL',
    [nowIso(), id]
  );
  return result.changes > 0;
}

async function invalidateAuthTokens(userId, purpose) {
  await run(
    `UPDATE auth_tokens SET used_at = COALESCE(used_at, ?)
     WHERE user_id = ? AND purpose = ?`,
    [nowIso(), userId, purpose]
  );
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function getJourney(userId) {
  const row = await get('SELECT visited_json FROM journey WHERE user_id = ?', [userId]);
  return row ? parseJsonArray(row.visited_json) : [];
}

async function saveJourney(userId, visited) {
  await run(
    `INSERT INTO journey (user_id, visited_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       visited_json = excluded.visited_json,
       updated_at = excluded.updated_at`,
    [userId, JSON.stringify(visited), nowIso()]
  );
  return visited;
}

async function upsertUserRoadmapWith(tx, userId, roadmapId, {
  status = 'active', isRecommended = false,
} = {}) {
  const now = nowIso();
  if (isRecommended) {
    await tx.run(
      'UPDATE user_roadmaps SET is_recommended = ? WHERE user_id = ?',
      [false, userId]
    );
  }
  const recommendedSql = tx.driver === 'postgres'
    ? 'user_roadmaps.is_recommended OR excluded.is_recommended'
    : 'MAX(user_roadmaps.is_recommended, excluded.is_recommended)';
  await tx.run(
    `INSERT INTO user_roadmaps
       (user_id, roadmap_id, status, is_recommended, started_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, roadmap_id) DO UPDATE SET
       status = excluded.status,
       is_recommended = ${recommendedSql},
       updated_at = excluded.updated_at`,
    [userId, roadmapId, status, isRecommended, now, now]
  );
}

async function getUserRoadmaps(userId) {
  const rows = await all(
    `SELECT * FROM user_roadmaps WHERE user_id = ?
     ORDER BY is_recommended DESC, updated_at DESC`,
    [userId]
  );
  return rows.map((row) => ({
    roadmapId: row.roadmap_id,
    status: row.status,
    isRecommended: Boolean(row.is_recommended),
    startedAt: isoDate(row.started_at),
    updatedAt: isoDate(row.updated_at),
  }));
}

async function upsertUserRoadmap(userId, roadmapId, options = {}) {
  await upsertUserRoadmapWith(makeExecutor(), userId, roadmapId, options);
  return (await getUserRoadmaps(userId)).find((row) => row.roadmapId === roadmapId);
}

async function saveQuizAttempt(userId, {
  answers, recommendedRoadmapId, runnerUpIds, quizVersion,
}) {
  return withTransaction(async (tx) => {
    const id = await tx.insert(
      `INSERT INTO quiz_attempts
         (user_id, answers_json, recommended_roadmap_id, runner_up_json, quiz_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        userId,
        JSON.stringify(answers),
        recommendedRoadmapId,
        JSON.stringify(runnerUpIds),
        quizVersion,
        nowIso(),
      ]
    );
    await upsertUserRoadmapWith(tx, userId, recommendedRoadmapId, {
      status: 'active',
      isRecommended: true,
    });
    // Bound free-tier storage: retain the latest 100 attempts per account.
    await tx.run(
      `DELETE FROM quiz_attempts WHERE user_id = ? AND id NOT IN (
         SELECT id FROM quiz_attempts WHERE user_id = ? ORDER BY id DESC LIMIT 100
       )`,
      [userId, userId]
    );
    return { id, answers, recommendedRoadmapId, runnerUpIds, quizVersion };
  });
}

async function listQuizAttempts(userId) {
  const rows = await all(
    'SELECT * FROM quiz_attempts WHERE user_id = ? ORDER BY id DESC LIMIT 100',
    [userId]
  );
  return rows.map((row) => ({
    id: row.id,
    answers: parseJsonArray(row.answers_json),
    recommendedRoadmapId: row.recommended_roadmap_id,
    runnerUpIds: parseJsonArray(row.runner_up_json),
    quizVersion: row.quiz_version,
    createdAt: isoDate(row.created_at),
  }));
}

async function setTopicProgress(userId, roadmapId, topicId, status) {
  return withTransaction(async (tx) => {
    await upsertUserRoadmapWith(tx, userId, roadmapId, { status: 'active' });
    const now = nowIso();
    await tx.run(
      `INSERT INTO topic_progress
         (user_id, roadmap_id, topic_id, status, completed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, roadmap_id, topic_id) DO UPDATE SET
         status = excluded.status,
         completed_at = CASE
           WHEN excluded.status = 'completed'
             THEN COALESCE(topic_progress.completed_at, excluded.updated_at)
           ELSE NULL
         END,
         updated_at = excluded.updated_at`,
      [userId, roadmapId, topicId, status, status === 'completed' ? now : null, now]
    );
    return { roadmapId, topicId, status };
  });
}

async function getTopicProgress(userId) {
  const rows = await all(
    `SELECT roadmap_id, topic_id, status, completed_at, updated_at
     FROM topic_progress WHERE user_id = ?`,
    [userId]
  );
  return rows.map((row) => ({
    roadmapId: row.roadmap_id,
    topicId: row.topic_id,
    status: row.status,
    completedAt: isoDate(row.completed_at),
    updatedAt: isoDate(row.updated_at),
  }));
}

async function listBookmarks(userId) {
  const rows = await all(
    'SELECT resource_id, created_at FROM bookmarks WHERE user_id = ? ORDER BY created_at DESC',
    [userId]
  );
  return rows.map((row) => ({
    resourceId: row.resource_id,
    createdAt: isoDate(row.created_at),
  }));
}

async function addBookmark(userId, resourceId) {
  await run(
    `INSERT INTO bookmarks (user_id, resource_id, created_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id, resource_id) DO NOTHING`,
    [userId, resourceId, nowIso()]
  );
  return listBookmarks(userId);
}

async function removeBookmark(userId, resourceId) {
  await run(
    'DELETE FROM bookmarks WHERE user_id = ? AND resource_id = ?',
    [userId, resourceId]
  );
  return listBookmarks(userId);
}

async function mergeBookmarks(userId, resourceIds) {
  const unique = [...new Set(resourceIds)];
  await withTransaction(async (tx) => {
    for (const resourceId of unique) {
      await tx.run(
        `INSERT INTO bookmarks (user_id, resource_id, created_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id, resource_id) DO NOTHING`,
        [userId, resourceId, nowIso()]
      );
    }
  });
  return listBookmarks(userId);
}

async function createFeedback({
  userId = null, type, pageUrl = null, roadmapId = null, resourceId = null, message,
}) {
  const id = await makeExecutor().insert(
    `INSERT INTO feedback_reports
       (user_id, type, page_url, roadmap_id, resource_id, message, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
    [userId, type, pageUrl, roadmapId, resourceId, message, nowIso()]
  );
  return {
    id,
    userId,
    type,
    pageUrl,
    roadmapId,
    resourceId,
    message,
    status: 'open',
  };
}

async function listFeedbackForUser(userId) {
  const rows = await all(
    `SELECT id, type, page_url, roadmap_id, resource_id, message, status, created_at
     FROM feedback_reports WHERE user_id = ? ORDER BY id DESC`,
    [userId]
  );
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    pageUrl: row.page_url,
    roadmapId: row.roadmap_id,
    resourceId: row.resource_id,
    message: row.message,
    status: row.status,
    createdAt: isoDate(row.created_at),
  }));
}

async function pingDb() {
  const row = await get('SELECT 1 AS ok');
  return Number(row?.ok) === 1;
}

module.exports = {
  initDb,
  migrate,
  getDb,
  closeDb,
  getDatabaseInfo,
  resolveDatabaseConfig,
  validateDatabaseConfig,
  buildPostgresPoolConfig,
  POSTGRES_MIGRATIONS,
  createUser,
  findUserByEmail,
  findUserById,
  findUserAuthById,
  updateUserName,
  updateUserPassword,
  markEmailVerified,
  deleteUser,
  createSession,
  findSessionByTokenHash,
  revokeSessionByTokenHash,
  revokeAllSessions,
  createAuthToken,
  findAuthToken,
  consumeAuthToken,
  invalidateAuthTokens,
  getJourney,
  saveJourney,
  saveQuizAttempt,
  listQuizAttempts,
  upsertUserRoadmap,
  getUserRoadmaps,
  setTopicProgress,
  getTopicProgress,
  listBookmarks,
  addBookmark,
  removeBookmark,
  mergeBookmarks,
  createFeedback,
  listFeedbackForUser,
  pingDb,
  DB_PATH,
};

/**
 * Optional PostgreSQL integration test.
 *
 * Runs only when TEST_DATABASE_URL points to a throwaway PostgreSQL/Neon
 * database. It is skipped in normal local/CI runs without that variable and
 * must never point at production data.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const maybeTest = testDatabaseUrl ? test : test.skip;

maybeTest('PostgreSQL migrations and core account/progress flow', async () => {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.PADHLO_DB_DRIVER = 'postgres';
  delete require.cache[require.resolve('../server/db')];
  const db = require('../server/db');
  const email = `pg-integration-${Date.now()}@padhlo.dev`;
  let user;
  try {
    const migration = await db.migrate();
    assert.equal(migration.driver, 'postgres');
    assert.ok(migration.migrations.length >= 2);
    assert.equal(await db.pingDb(), true);

    user = await db.createUser({
      name: 'Postgres Integration',
      email,
      passwordHash: 'not-a-real-password-hash',
    });
    assert.equal((await db.findUserByEmail(email)).id, user.id);

    await db.saveQuizAttempt(user.id, {
      answers: ['web'],
      recommendedRoadmapId: 'web-development',
      runnerUpIds: [],
      quizVersion: 1,
    });
    await db.setTopicProgress(
      user.id,
      'web-development',
      'web-development-basics',
      'completed'
    );
    await db.saveJourney(user.id, ['web-development']);
    await db.addBookmark(user.id, 'mdn-html');

    assert.equal((await db.listQuizAttempts(user.id)).length, 1);
    assert.equal((await db.getTopicProgress(user.id))[0].status, 'completed');
    assert.deepEqual(await db.getJourney(user.id), ['web-development']);
    assert.equal((await db.listBookmarks(user.id))[0].resourceId, 'mdn-html');
  } finally {
    if (user) await db.deleteUser(user.id).catch(() => {});
    await db.closeDb();
  }
});

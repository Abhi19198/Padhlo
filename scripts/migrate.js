'use strict';

/**
 * Apply versioned database migrations.
 *
 * Production: DATABASE_URL=postgresql://... npm run migrate
 * Local:      npm run migrate   (SQLite)
 *
 * Safe to run repeatedly; applied migrations are recorded in
 * schema_migrations and skipped. Never put DATABASE_URL in Git or logs.
 */

const db = require('../server/db');

async function main() {
  const result = await db.migrate();
  console.log(`Database ready (${result.driver}); migrations: ${
    result.migrations.map((m) => `${m.version}:${m.name}`).join(', ')
  }`);
  await db.closeDb();
}

if (require.main === module) {
  main().catch(async (error) => {
    console.error(`Migration failed: ${error.message}`);
    await db.closeDb().catch(() => {});
    process.exitCode = 1;
  });
}

module.exports = { main };

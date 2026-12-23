'use strict';

/**
 * Restore a pg_dump custom-format backup into PostgreSQL.
 *
 * Restore drill (throwaway Neon branch/database first):
 *   DATABASE_URL='postgresql://...throwaway...' \
 *     npm run restore:pg -- backups/padhlo-....dump --force
 *
 * --force is required. This replaces objects in the target database
 * (pg_restore --clean --if-exists), so never point it at production
 * without a fresh backup and a deliberate recovery decision.
 * DATABASE_URL is passed through the environment, never printed.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function restorePostgres(backupPath, { force = false } = {}, env = process.env) {
  if (!force) {
    throw new Error('Refusing to restore without --force. Use a throwaway database for drills.');
  }
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required for a PostgreSQL restore');
  }
  const backup = path.resolve(backupPath);
  if (!fs.existsSync(backup) || fs.statSync(backup).size === 0) {
    throw new Error(`Backup not found or empty: ${backup}`);
  }
  const result = spawnSync('pg_restore', [
    '--clean',
    '--if-exists',
    '--no-owner',
    '--no-privileges',
    backup,
  ], {
    env: { ...env, PGDATABASE: env.DATABASE_URL },
    encoding: 'utf8',
  });
  if (result.error?.code === 'ENOENT') {
    throw new Error('pg_restore not found. Install the free PostgreSQL client tools first.');
  }
  if (result.status !== 0) {
    throw new Error(`pg_restore failed with exit code ${result.status}`);
  }
  return backup;
}

if (require.main === module) {
  const backup = process.argv[2];
  const force = process.argv.includes('--force');
  if (!backup) {
    console.error('Usage: npm run restore:pg -- <backup.dump> --force');
    process.exitCode = 1;
  } else {
    try {
      restorePostgres(backup, { force });
      console.log('PostgreSQL restore completed. Run npm run migrate and the smoke checks next.');
    } catch (error) {
      console.error(`PostgreSQL restore failed: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

module.exports = { restorePostgres };

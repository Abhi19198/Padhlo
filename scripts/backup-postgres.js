'use strict';

/**
 * Weekly Neon/PostgreSQL backup with pg_dump (custom format).
 *
 * Usage (run from the owner's machine, not inside Render Free):
 *   DATABASE_URL='postgresql://...' npm run backup:pg
 *   DATABASE_URL='postgresql://...' node scripts/backup-postgres.js backups/padhlo.dump
 *
 * Requires the free PostgreSQL client tools (pg_dump) installed locally.
 * DATABASE_URL is passed to pg_dump through its environment, never as a
 * command-line argument and never printed. Store dumps outside Git and
 * outside the app directory; test a restore before trusting a backup.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function defaultOutput() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(__dirname, '..', 'backups', `padhlo-${stamp}.dump`);
}

function backupPostgres(outputPath, env = process.env) {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required for a PostgreSQL backup');
  }
  const output = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const result = spawnSync('pg_dump', [
    '--format=custom',
    '--no-owner',
    '--no-privileges',
    `--file=${output}`,
  ], {
    env: { ...env, PGDATABASE: env.DATABASE_URL },
    encoding: 'utf8',
  });
  if (result.error?.code === 'ENOENT') {
    throw new Error('pg_dump not found. Install the free PostgreSQL client tools first.');
  }
  if (result.status !== 0) {
    // Do not echo stderr verbatim: it can contain connection details.
    throw new Error(`pg_dump failed with exit code ${result.status}`);
  }
  if (!fs.existsSync(output) || fs.statSync(output).size === 0) {
    throw new Error('pg_dump did not produce a non-empty backup file');
  }
  return output;
}

if (require.main === module) {
  try {
    const written = backupPostgres(process.argv[2] || defaultOutput());
    console.log(`PostgreSQL backup written: ${written}`);
    console.log('Next: test it with npm run restore:pg against a throwaway database.');
  } catch (error) {
    console.error(`PostgreSQL backup failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { backupPostgres, defaultOutput };

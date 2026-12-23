'use strict';

/**
 * Restore a SQLite backup created by scripts/backup-db.js.
 *
 * Stop the Padhlo server first, then run:
 *   node scripts/restore-db.js backups/padhlo-....db --force
 *
 * The current database is copied to <db>.pre-restore-<timestamp> before it
 * is replaced. --force is required so a restore can never happen by accident.
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function assertIntegrity(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db.prepare('PRAGMA integrity_check').get();
    const result = row?.integrity_check || Object.values(row || {})[0];
    if (result !== 'ok') throw new Error(`Integrity check failed: ${result}`);
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'"
    ).all();
    if (!tables.length) throw new Error('Backup does not look like a Padhlo database (users table missing)');
  } finally {
    db.close();
  }
}

function restoreDatabase(backupPath, targetPath, { force = false } = {}) {
  if (!force) throw new Error('Refusing to restore without --force. Stop the server first.');
  const backup = path.resolve(backupPath);
  const target = path.resolve(targetPath);
  if (!fs.existsSync(backup)) throw new Error(`Backup not found: ${backup}`);
  if (backup === target) throw new Error('Backup and target database must be different files');
  assertIntegrity(backup);

  fs.mkdirSync(path.dirname(target), { recursive: true });
  let safetyCopy = null;
  if (fs.existsSync(target)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    safetyCopy = `${target}.pre-restore-${stamp}`;
    fs.copyFileSync(target, safetyCopy);
  }
  const temp = `${target}.restore-tmp`;
  fs.copyFileSync(backup, temp);
  assertIntegrity(temp);
  fs.renameSync(temp, target);
  // Remove stale WAL/journal files from the replaced database.
  for (const suffix of ['-wal', '-shm', '-journal']) {
    fs.rmSync(`${target}${suffix}`, { force: true });
  }
  return { target, safetyCopy };
}

if (require.main === module) {
  const backup = process.argv[2];
  const force = process.argv.includes('--force');
  const target = process.env.PADHLO_DB
    || path.join(__dirname, '..', 'data', 'padhlo.db');
  if (!backup) {
    console.error('Usage: node scripts/restore-db.js <backup.db> --force');
    process.exitCode = 1;
  } else {
    try {
      const result = restoreDatabase(backup, target, { force });
      console.log(`Restored: ${result.target}`);
      if (result.safetyCopy) console.log(`Previous database kept at: ${result.safetyCopy}`);
    } catch (error) {
      console.error(`Restore failed: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

module.exports = { restoreDatabase, assertIntegrity };

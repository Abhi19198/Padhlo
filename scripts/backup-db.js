'use strict';

/**
 * Create a consistent SQLite backup with VACUUM INTO.
 *
 * Usage:
 *   node scripts/backup-db.js [output-path]
 *   PADHLO_DB=/path/to/padhlo.db node scripts/backup-db.js backups/padhlo.db
 *
 * The backup is a normal SQLite file. Keep it outside Git and outside the
 * app's public static directory.
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function defaultOutput() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(__dirname, '..', 'backups', `padhlo-${stamp}.db`);
}

function backupDatabase(sourcePath, outputPath) {
  const source = path.resolve(sourcePath);
  const output = path.resolve(outputPath);
  if (!fs.existsSync(source)) {
    throw new Error(`Database not found: ${source}`);
  }
  if (source === output) {
    throw new Error('Backup output must be different from the source database');
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  if (fs.existsSync(output)) fs.rmSync(output);

  const db = new DatabaseSync(source, { readOnly: true });
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    db.prepare('VACUUM INTO ?').run(output);
  } finally {
    db.close();
  }

  const check = new DatabaseSync(output, { readOnly: true });
  try {
    const row = check.prepare('PRAGMA integrity_check').get();
    const result = row?.integrity_check || Object.values(row || {})[0];
    if (result !== 'ok') throw new Error(`Backup integrity check failed: ${result}`);
  } finally {
    check.close();
  }
  return output;
}

if (require.main === module) {
  const source = process.env.PADHLO_DB
    || path.join(__dirname, '..', 'data', 'padhlo.db');
  const output = process.argv[2] || defaultOutput();
  try {
    const written = backupDatabase(source, output);
    console.log(`Backup written: ${written}`);
  } catch (error) {
    console.error(`Backup failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { backupDatabase };

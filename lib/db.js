'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

function open(dir) {
  fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'zed.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      pass_hash TEXT NOT NULL,
      role TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      must_change INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_login TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      musteri TEXT NOT NULL,
      yetkili TEXT NOT NULL DEFAULT '',
      telefon TEXT NOT NULL DEFAULT '',
      tur TEXT NOT NULL,
      is_adi TEXT NOT NULL,
      adres TEXT NOT NULL DEFAULT '',
      olcu TEXT NOT NULL DEFAULT '',
      adet INTEGER NOT NULL DEFAULT 1,
      teslim TEXT NOT NULL,
      st INTEGER NOT NULL DEFAULT 0,
      okey TEXT NOT NULL DEFAULT '',
      notlar TEXT NOT NULL DEFAULT '',
      gecikme TEXT NOT NULL DEFAULT '',
      oncelik TEXT NOT NULL DEFAULT 'Normal',
      montaj INTEGER NOT NULL DEFAULT 1,
      vinc INTEGER NOT NULL DEFAULT 0,
      check_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS job_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      at TEXT NOT NULL,
      user_id INTEGER,
      user_name TEXT NOT NULL,
      text TEXT NOT NULL,
      early INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      path TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_st ON jobs(st);
    CREATE INDEX IF NOT EXISTS idx_log_job ON job_log(job_id);
    CREATE INDEX IF NOT EXISTS idx_files_job ON files(job_id);
  `);
  return db;
}
module.exports = { open };

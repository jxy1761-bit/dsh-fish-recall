/**
 * 潮笺 · 台账基础（由 AstrBot 潮笺 ledger.py 移植）：作用域、时间格式、只读连接与更正表。
 */
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { sha256, bigrams, intersect } from './text.js';

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS revisions(
 scope TEXT, uid TEXT, stamp REAL, disputed TEXT, challenge TEXT, note TEXT,
 PRIMARY KEY(scope,uid));
CREATE INDEX IF NOT EXISTS disputes ON revisions(scope,stamp DESC);
`;

/** 作用域 = sha256([会话, 对话, 人格])，与 AstrBot 版同构。 */
export function scopeOf(ownerSession, conversationId, personaId) {
  if (!ownerSession || !conversationId || !personaId) return null;
  return sha256(JSON.stringify([ownerSession, conversationId, personaId]));
}

/** 时区：空字符串沿用主机本地时区；支持 IANA 名称。 */
export function makeClock(timezone) {
  const tz = typeof timezone === 'string' ? timezone.trim() : '';
  if (!tz) {
    return {
      zone: '',
      parts(at) {
        const d = new Date(at * 1000);
        return { y: d.getFullYear(), m: String(d.getMonth() + 1).padStart(2, '0'), d: String(d.getDate()).padStart(2, '0'), hh: String(d.getHours()).padStart(2, '0'), mm: String(d.getMinutes()).padStart(2, '0') };
      },
    };
  }
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  } catch {
    throw new Error('时区不可用');
  }
  return {
    zone: tz,
    parts(at) {
      const out = {};
      for (const p of fmt.formatToParts(new Date(at * 1000))) out[p.type] = p.value;
      return { y: Number(out.year), m: out.month, d: out.day, hh: out.hour === '24' ? '00' : out.hour, mm: out.minute };
    },
  };
}

export function formatDate(clock, at) {
  const p = clock.parts(at);
  return `${String(p.y).padStart(4, '0')}-${p.m}-${p.d} ${p.hh}:${p.mm}`;
}

export function dayString(clock, at) {
  return formatDate(clock, at).slice(0, 10);
}

export function openDb(path, { readonly = false } = {}) {
  if (readonly) return new DatabaseSync(path, { readOnly: true });
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2000;');
  return db;
}

export function initSchema(db) {
  db.exec(SCHEMA);
}

/** 原地更正：仅当被质疑的原话确实存在于该作用域时登记。 */
export function revise(path, bucket, mid, at, incoming, dispute) {
  if (!bucket || !mid || !Array.isArray(dispute) || dispute.length !== 2 || !dispute.every(s => typeof s === 'string' && s) || !incoming.includes(dispute[1])) return false;
  const uid = sha256(String(mid));
  const db = openDb(path);
  try {
    db.exec(SCHEMA);
    const stmt = db.prepare(`INSERT OR IGNORE INTO revisions
      SELECT ?,?,?,?,?,? WHERE EXISTS (
        SELECT 1 FROM records WHERE kind='我的原话' AND NOT hidden AND instr(body,?) > 0
      )`);
    const r = stmt.run(bucket, uid, at, dispute[0], dispute[1], '', dispute[0]);
    return r.changes > 0;
  } finally { db.close(); }
}

export { bigrams, sha256, intersect };
export { existsSync };

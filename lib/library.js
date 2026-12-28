/**
 * 潮笺 · 作用域记忆库（由 AstrBot 潮笺 library.py / evidence.inspect_panel 移植）。
 * 每个作用域一个 book.sqlite3；关键词检索在本机运行，可选 OpenAI 兼容嵌入做混合检索。
 */
import { mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { openDb, formatDate, bigrams, intersect, sha256, SCHEMA } from './ledger.js';
import { DDL, insert, reference, render, delivered, digest } from './book.js';
import { attachReceipts } from './evidence.js';
import { PRIVATE, UNSAFE, compact, stage, safeText, EMPTY, NOISE, termKeys } from './text.js';

export function bounded(value, low, high, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) return fallback;
  return Math.trunc(value);
}

export class Library {
  constructor(path, bucket, config, clock, now = Date.now() / 1000, embedder = null) {
    this.path = path;
    this.scope = bucket;
    this.clock = clock;
    this.memory = config.memory || {};
    this.embedding = config.embedding || {};
    this.embedder = embedder;
    this.failed = 0;
    this.skipped = 0;
    this.error = '';
    this.nextProbe = 0;
    this.timer = null;
    this.stopped = false;
    this.controller = new AbortController();
    this.proofDays=bounded(config.tide?.history_days,1,90,7);
    this.retention = bounded(this.memory.metrics_days, 1, 365, 30) * 86400;
    mkdirSync(dirname(path), { recursive: true });
    const db = openDb(path);
    try {
      db.exec(DDL + SCHEMA);
      db.exec('BEGIN IMMEDIATE');
      const settings = Object.fromEntries(db.prepare('SELECT key,value FROM binding').all().map(r => [r.key, r.value]));
      if (settings.identity && settings.identity !== bucket) throw new Error('Unexpected memory binding');
      db.prepare("INSERT OR IGNORE INTO binding VALUES('identity',?)").run(bucket);
      if (embedder) {
        const encoder = db.prepare("SELECT value FROM binding WHERE key='encoder'").get()?.value;
        if (encoder !== embedder.identity) {
          db.prepare('UPDATE dense SET pending=1, vec=NULL').run();
          db.prepare("INSERT OR REPLACE INTO binding VALUES('encoder',?)").run(embedder.identity);
        }
      }
      db.prepare('DELETE FROM scans WHERE at<?').run(now - this.retention);
      db.exec('COMMIT');
    } finally { db.close(); }
  }

  /** 可选向量队列：只在显式配置嵌入接口后启动；失败时退避并保留待编码记录。 */
  start() {
    if (!this.embedder || this.timer) return;
    const loop = async () => {
      if (this.stopped) return;
      try {
        const batch = this.pendingBatch();
        if (batch.length) {
          const vectors = await this.embedder.encode(batch.map(b => b.text), this.controller.signal);
          if (this.stopped) return;
          this.saveVectors(batch, vectors);
          this.error = '';
          this.timer = setTimeout(loop, Math.max(1, bounded(this.embedding.interval, 1, 300, 6)) * 1000);
          return;
        }
      } catch (e) {
        if (this.stopped) return;
        this.failed++;
        this.error = /http|embedding|vector/i.test(String(e?.message || e)) ? 'encoder' : 'storage';
        this.timer = setTimeout(loop, 120000);
        return;
      }
      this.timer = setTimeout(loop, 30000);
      if (this.timer.unref) this.timer.unref();
    };
    this.timer = setTimeout(loop, 300);
    if (this.timer.unref) this.timer.unref();
  }
  stop() { this.stopped = true; this.controller.abort(); if (this.timer) { clearTimeout(this.timer); this.timer = null; } }
  pendingBatch() {
    const now = Date.now() / 1000;
    const limit = bounded(this.embedding.batch_size, 1, 32, 4);
    const db = openDb(this.path, { readonly: true });
    try {
      return db.prepare(`SELECT d.rid AS rid, substr(group_concat(p.line,'。'),1,560) AS text FROM dense d JOIN pieces p ON d.rid=p.rid JOIN records r ON r.id=d.rid
        WHERE d.pending=1 AND NOT r.hidden AND p.label NOT IN ('旧表述记录','已撤销措辞') AND (p.expiry IS NULL OR p.expiry=0 OR p.expiry>?)
        GROUP BY d.rid ORDER BY d.rid DESC LIMIT ?`).all(now, limit).map(r => ({ rid: r.rid, text: r.text }));
    } finally { db.close(); }
  }
  saveVectors(batch, vectors) {
    const db = openDb(this.path);
    try {
      const stmt = db.prepare('UPDATE dense SET vec=?,pending=0 WHERE rid=? AND pending=1 AND EXISTS (SELECT 1 FROM records WHERE id=dense.rid AND NOT hidden)');
      for (let i = 0; i < batch.length; i++) {
        const v = vectors[i];
        const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
        stmt.run(bytes, batch[i].rid);
      }
    } finally { db.close(); }
  }

  /** 保存一轮已完成的私聊对话（用户原话 + 角色回复）。 */
  saveTurn(mid, at, incoming, reply, deliveredAt) {
    const db = openDb(this.path);
    try { db.exec('BEGIN IMMEDIATE'); const n = delivered(db, this.scope, mid, at, incoming, reply, deliveredAt); db.exec('COMMIT'); return n; }
    finally { db.close(); }
  }

  saveNote(memory, at) {
    const text = memory.trim();
    const key = 'note:' + digest(this.scope + '\u0000' + text);
    const db = openDb(this.path);
    try {
      db.exec('BEGIN IMMEDIATE');
      const rid = insert(db, key, 'owner', at, '手记', text);
      const row = db.prepare('SELECT id FROM records WHERE id=? AND NOT hidden').get(rid);
      db.exec('COMMIT');
      return row ? row.id : null;
    } finally { db.close(); }
  }

  archive(ids, now, cooldown) {
    const db = openDb(this.path);
    try {
      db.exec('BEGIN IMMEDIATE');
      if (db.prepare('SELECT 1 AS x FROM archived WHERE at>?').get(now - cooldown)) { db.exec('ROLLBACK'); return { ok: false, reason: 'cooling' }; }
      let changed = 0;
      for (const rid of new Set(ids)) {
        const r = db.prepare("UPDATE records SET hidden=1 WHERE id=? AND lane='owner' AND NOT hidden").run(rid);
        if (r.changes) { db.prepare('INSERT OR REPLACE INTO archived VALUES(?,?)').run(rid, now); changed++; }
      }
      db.exec('COMMIT');
      return { ok: true, changed };
    } finally { db.close(); }
  }

  /** 本地检索：自动引用（automatic_limit）或模型主动查找（tool_limit）；可选混合向量与行动回执。 */
  async search(query, mid, { explicit = false, receipts = [], days = 7 } = {}) {
    const start = performance.now();
    if (!query || !query.trim() || PRIVATE.test(query) || UNSAFE.test(query)) return { text: '', ids: [] };
    const limit = bounded(explicit ? this.memory.tool_limit : this.memory.automatic_limit, 1, explicit ? 20 : 12, explicit ? 6 : 4);
    const active = new Set(termKeys(query));
    for (const w of NOISE) active.delete(w);
    let vector = null;
    const nowMs = Date.now();
    if (this.embedder && active.size && nowMs >= this.nextProbe) {
      try { vector = (await this.embedder.encode([query], this.controller.signal))[0]; }
      catch { this.failed++; this.nextProbe = nowMs + 90000; this.error = 'encoder'; }
    }
    if (this.stopped) return { text: '', ids: [] };
    let matches = { timeline: [], blocked: 0, corrections: [], candidates: 0, milestones: [] };
    if (active.size || vector) {
      matches = reference(this.path, this.scope, query, {
        limit, explicit, cooldown: bounded(this.memory.cooldown, 0, 86400, 120), clock: this.clock, now: nowMs / 1000,
        vector, threshold: (Number.isFinite(this.embedding.threshold) && this.embedding.threshold >= 0 && this.embedding.threshold <= 1 ? this.embedding.threshold : 0.64),
      });
    }
    const originals = [...matches.timeline];
    if (receipts?.length || nowMs>=(this.nextProofCleanup||0)) {
      try { attachReceipts(matches, receipts, query, { now: nowMs / 1000, days, clock: this.clock, path:this.path, scope:this.scope }); this.nextProofCleanup=nowMs+3600000; }
      catch { this.failed++; }
    }
    matches.timeline.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const text = render(matches, query, explicit, bounded(this.memory.budget, 500, 6000, 1450));
    const stamp = Date.now() / 1000;
    try {
      const db = openDb(this.path);
      try {
        db.prepare('INSERT OR IGNORE INTO scans VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
          digest(this.scope + String(mid) + query + String(explicit)), stamp, 'owner', matches.candidates,
          originals.filter(x => x.kind !== 'outcome').length, Math.max(0, matches.timeline.length - originals.length), matches.blocked,
          matches.corrections.length, matches.timeline.length, vector ? 1 : 0, Math.round(performance.now() - start),
          matches.timeline.reduce((m, x) => (m && m < x.at ? m : x.at), matches.timeline[0]?.at || '') || '',
          originals.reduce((n, x) => n + (x.verified ? 1 : 0), 0),
        );
        db.prepare('DELETE FROM scans WHERE at<? OR uid IN (SELECT uid FROM scans ORDER BY at DESC LIMIT -1 OFFSET 1000)').run(stamp - this.retention);
      } finally { db.close(); }
    } catch { this.skipped++; }
    const ids = originals.filter(x => x.kind !== 'outcome' && text.split('\n').some(line => line.startsWith('#' + x.source + ' '))).map(x => x.source);
    return { text, ids };
  }

  /** 面板统计：只读数字与时间，不加载消息正文。 */
  snapshot() {
    const now = Date.now() / 1000;
    const db = openDb(this.path, { readonly: true });
    try {
      const count = (sql, ...args) => db.prepare(sql).get(...args).c;
      const counts = {
        pending: this.embedder ? count('SELECT count(*) AS c FROM dense d JOIN records r ON r.id=d.rid WHERE d.pending AND NOT r.hidden') : 0,
        new: count('SELECT count(*) AS c FROM records WHERE NOT hidden'),
        archived: count('SELECT count(*) AS c FROM archived'),
        revisions: count('SELECT count(*) AS c FROM revisions'),
      };
      const labels = Object.fromEntries(db.prepare(`SELECT label,count(*) AS c FROM pieces p JOIN records r ON r.id=p.rid
        WHERE NOT hidden AND (expiry IS NULL OR expiry=0 OR expiry>?) GROUP BY label`).all(now).map(r => [r.label, r.c]));
      counts.fragments = Object.entries(labels).filter(([k]) => !['旧表述记录', '已撤销措辞'].includes(k)).reduce((n, [, v]) => n + v, 0);
      counts.community = (labels['社区见闻'] || 0) + (labels['社区转述已校正'] || 0);
      counts.exchanges = labels['社区互动'] || 0;
      counts.retired = (labels['旧表述记录'] || 0) + (labels['已撤销措辞'] || 0);
      const claims = Object.fromEntries(db.prepare("SELECT CASE WHEN kind='手记' THEN 'note' ELSE 'quote' END AS basis,count(*) AS c FROM records WHERE NOT hidden GROUP BY basis").all().map(r => [r.basis, r.c]));
      const proof = {
        receipts: count('SELECT count(*) AS c FROM evidence_receipt WHERE scope=? AND stamp BETWEEN ? AND ?',this.scope,now-this.proofDays*86400,now),
        edges: db.prepare("SELECT e.sig,p.line FROM evidence_edge e JOIN evidence_receipt a USING(key) JOIN pieces p ON p.id=e.pid JOIN records r ON r.id=p.rid WHERE NOT r.hidden AND a.scope=? AND a.stamp BETWEEN ? AND ? AND (NOT COALESCE(p.expiry,0) OR p.expiry>?) AND p.label NOT IN ('已撤销措辞','旧表述记录')").all(this.scope,now-this.proofDays*86400,now,now).filter(x=>x.sig===digest(x.line)).length,
        claims, jobs: {},
      };
      const rows = db.prepare(`SELECT at,channel,candidates,hits,external,blocked,corrections,steps,hybrid,ms,oldest,quotes
        FROM scans WHERE at>=? ORDER BY at DESC LIMIT 1000`).all(now - this.retention).map(r => ({ ...r }));
      const metrics = { total: rows.length, owner: rows.length };
      for (const key of ['candidates', 'hits', 'external', 'blocked', 'hybrid', 'quotes']) metrics[key] = rows.reduce((n, r) => n + (r[key] || 0), 0);
      metrics.corrected = rows.filter(r => r.corrections > 0).length;
      metrics.with_timeline = rows.filter(r => r.steps >= 2).length;
      metrics.failed = this.failed;
      metrics.dropped = this.skipped;
      const recent = rows.slice(0, 20).map(r => ({ ...r, at: formatDate(this.clock, r.at) }));
      return { counts, metrics, evidence: proof, recent, last_run: rows.length ? recent[0].at : 0, last_error: this.error, embedding_enabled: Boolean(this.embedder) };
    } finally { db.close(); }
  }
}

/** 面板明细：只展示局部、有效片段（evidence.inspect_panel 的移植）。 */
export function inspectPanel(path, filterText, offset, clock, now = Date.now() / 1000, days = 7) {
  if (!existsSync(path)) return { rows: [], more: false };
  const db = openDb(path, { readonly: true });
  try {
    const revisions = db.prepare("SELECT disputed FROM revisions WHERE disputed!='' AND stamp<=?").all(now).map(r => r.disputed).map(value => ({
      claim: compact(value), keys: bigrams(value),
      parts: value.split(/[，。！？]/).map(s => s.trim()).filter(s => s.length >= 6).map(compact),
    }));
    const q = filterText || '';
    const sql = `SELECT r.id,r.lane,r.kind,r.stamp,p.line,p.label,p.id AS pid
      FROM records r JOIN pieces p ON r.id=p.rid
      WHERE NOT r.hidden AND (p.expiry IS NULL OR p.expiry=0 OR p.expiry>?)
      AND p.label NOT IN ('已撤销措辞','旧表述记录')
      AND (instr(p.line,?) OR cast(r.id as text)=? OR ?='')
      ORDER BY r.stamp DESC,r.id DESC,p.id LIMIT 121 OFFSET ?`;
    const page = db.prepare(sql).all(now, q, q.replace(/^#+/, ''), q, offset);
    const rows = [];
    for (const row of page.slice(0, 120)) {
      if (!safeText(row.line)) continue;
      if (revisions.length) {
        const normLine = compact(row.line);
        const bt = bigrams(row.line);
        const hit = revisions.some(rv => (rv.claim && normLine.includes(rv.claim)) || rv.parts.some(v => v && normLine.includes(v)) || intersect(bt, rv.keys).size >= Math.max(4, rv.keys.size * 0.56));
        if (hit) continue;
      }
      const stamp = formatDate(clock, row.stamp);
      const links = db.prepare('SELECT count(*) AS c FROM evidence_edge JOIN evidence_receipt USING(key) WHERE pid=? AND sig=? AND stamp BETWEEN ? AND ?').get(row.pid, digest(row.line),now-days*86400,now).c;
      rows.push({
        id: row.id, lane: row.lane, kind: row.kind, at: stamp, through: '',
        stage: stage(row.line, row.label), basis: 'live', partial: false, line: row.line.slice(0, 200),
        reason: (row.kind === '对方原话' || row.kind === '我的原话') ? '仅证实当时说过' : '个人手记',
        said: (row.kind === '对方原话' || row.kind === '我的原话') ? stamp : '', links,
      });
    }
    return { rows, more: page.length > 120 };
  } finally { db.close(); }
}

export { EMPTY };


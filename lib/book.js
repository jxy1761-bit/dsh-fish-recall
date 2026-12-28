/**
 * 潮笺 · 证据库（由 AstrBot 潮笺 book.py 移植）。
 * 同构 SQLite 结构：records / pieces / words(fts5) / dense / archived / scans。
 * DSH 版不提供向量嵌入（dense 保留队列位；没有嵌入提供方时 pending 不参与检索）。
 */
import { existsSync } from 'node:fs';
import {
  sha256, fragments, stage, safeText, compact, terms, termKeys, NOISE, UNSAFE, PRIVATE, labelFor,
  relevant, RETIRED, EXTERNAL, CORRECTED, isQuestion, lineageReminder, project, describe, UNKNOWN,
  UNRESOLVED, EMPTY, boundary, continuation, compatible, SPLIT,
} from './text.js';
import { rankPool, originalClauses, contextualize, spokenDays, QUOTES, objection as objectionFrom, calendarNote, hasRelative } from './anchors.js';
import { formatDate, dayString, bigrams, intersect, openDb } from './ledger.js';

export const DDL = `
CREATE TABLE IF NOT EXISTS binding(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, lane TEXT NOT NULL,
 stamp REAL NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, hidden INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS recency ON records(lane, stamp);
CREATE TABLE IF NOT EXISTS pieces(id INTEGER PRIMARY KEY, rid INTEGER NOT NULL REFERENCES records(id),
 label TEXT, line TEXT NOT NULL, expiry REAL, UNIQUE(rid,line));
CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(terms, tokenize='unicode61');
CREATE TABLE IF NOT EXISTS dense(rid INTEGER PRIMARY KEY, vec BLOB, pending INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS queue ON dense(pending,rid);
CREATE TABLE IF NOT EXISTS archived(rid INTEGER PRIMARY KEY,at REAL);
CREATE TABLE IF NOT EXISTS scans(uid TEXT PRIMARY KEY,at REAL,channel TEXT, candidates INT, hits INT,
 external INT,blocked INT,corrections INT,steps INT,hybrid INT,ms INT,oldest TEXT,quotes INT);
CREATE INDEX IF NOT EXISTS scanned ON scans(at);
CREATE TABLE IF NOT EXISTS evidence_receipt(
 key TEXT PRIMARY KEY,stamp REAL,kind TEXT,fingerprint TEXT,scope TEXT);
CREATE TABLE IF NOT EXISTS evidence_edge(
 pid INTEGER,key TEXT,sig TEXT,PRIMARY KEY(pid,key));
`;

export const digest = sha256;

/** 写入一条来源记录及其可检索分片（幂等：同一 uid 只存一次）。 */
export function insert(db, uid, lane, stamp, kind, body, opts = {}) {
  const row = db.prepare('INSERT OR IGNORE INTO records(id,uid,lane,stamp,kind,body) VALUES(?,?,?,?,?,?) RETURNING id').get(opts.number ?? null, uid, lane, stamp, kind, body);
  if (!row) return db.prepare('SELECT id FROM records WHERE uid=?').get(uid).id;
  const rid = row.id;
  const searchable = [];
  const frags = opts.pieces ?? [...fragments(body, kind)].map(([label, line]) => [label, line]);
  for (const [label, line, expiry] of frags) {
    const chars = [...new Set(line.match(/[\u4e00-\u9fff]/g) || [])];
    const t = [...termKeys(line), ...chars.sort()].join(' ');
    if (!t) continue;
    const p = db.prepare('INSERT OR IGNORE INTO pieces(rid,label,line,expiry) VALUES(?,?,?,?) RETURNING id').get(rid, label, line, expiry || null);
    if (p) {
      db.prepare('INSERT INTO words(rowid,terms) VALUES(?,?)').run(p.id, t);
      if (!['旧表述记录', '已撤销措辞'].includes(label)) searchable.push(line);
    }
  }
  if (searchable.length && (opts.vec !== undefined || opts.pending !== false)) {
    db.prepare('INSERT OR REPLACE INTO dense VALUES(?,?,?)').run(rid, opts.vec ?? null, opts.vec === undefined || opts.vec === null ? 1 : 0);
  }
  return rid;
}

const EXTRA_STOP = new Set(['外面', '这边', '说好', '替我', '不是', '没有', '一下', '咱们', '刚好', '好像', '你还', '你后', '你以', '做了', '好没', '你后', '后来', '了吗', '你昨', '的那', '那会', '这个', '会儿']);
const VAGUE_WORDS = '详细的原因 什么问题 什么情况 你看看 是不是 你知道吗 导致的 错误 你没有看到 怎么会 我今天 现在 之前 出了什么事 哪个插件 这个原因 给你 很多 一些 好多';
const REV_COMMON_WORDS = '今天 昨天 前天 明天 昨晚 昨日 是的 这件 事情 这个 那个 那是 记错 时间 不是 那天 你的 我的 说过';
const TODAY_STOP = '那就 就行 不过 现在 干什么 做什么 打算 准备 干嘛 做啥 接下来呢 眼下 你打 算干 么呀 好的 好吧 什么';

/**
 * 检索并排序可追溯片段（book.reference 的移植）。
 * 返回 { timeline, blocked, corrections, candidates }。
 */
export function reference(path, bucket, query, opts = {}) {
  const limit = opts.limit ?? 4;
  const explicit = opts.explicit === true;
  const cooldown = opts.cooldown ?? 120;
  const clock = opts.clock;
  const now = opts.now ?? Date.now() / 1000;
  const result = { timeline: [], blocked: 0, corrections: [], candidates: 0, milestones: [] };
  if (!bucket) return result;
  const content = query.replace(/(?:了|等|有|约)?[半一二三四五六七八九十百两零\d]+(?:个)?(?:分钟|小时|秒钟|秒|天|星期|周)(?:左右|了)?/g, ' ');
  const termSet = new Set(termKeys(content));
  for (const w of NOISE) termSet.delete(w);
  for (const w of EXTRA_STOP) termSet.delete(w);
  for (const t of [...termSet]) if (t.length <= 1) termSet.delete(t);
  const vague = new Set(termKeys(VAGUE_WORDS));
  const followUp = !explicit && !/上次|以前|之前|前天|昨天|昨日|昨晚|上周|上个|那天|记得|回忆|当年|过去|[0-9]+[年月日号]/.test(query) && /原因|出了什么|为什么|怎么回事|什么情况|怎么了|怎么会|咋回事|导致|怎么搞|刚才|刚刚/.test(query);

  const revisions = [];
  if (safeReadable(path)) {
    const db = openDb(path, { readonly: true });
    try {
      const rows = db.prepare('SELECT disputed,challenge,note,stamp FROM revisions WHERE scope=? AND stamp<=? ORDER BY stamp DESC').all(bucket, now);
      for (const row of rows) {
        if (!row.disputed) continue;
        const subject = bigrams(row.disputed + row.challenge + (row.note || ''));
        const specific = new Set(intersect(new Set(termKeys(row.disputed + ' ' + row.challenge + ' ' + (row.note || ''))), termSet));
        for (const w of vague) specific.delete(w);
        for (const w of termKeys(REV_COMMON_WORDS)) specific.delete(w);
        let note = row.note || '';
        if (!note) note = objectionFrom(row.disputed, row.challenge, row.stamp, query, clock);
        revisions.push({ claim: row.disputed, challenge: row.challenge, note, stamp: row.stamp });
        const overlapTerms = intersect(bigrams(query), subject);
        const ascii = [...specific].some(t => /^[a-z0-9_]{2,}$/i.test(t));
        if (note && specific.size && (overlapTerms.size >= 2 || ascii) && !PRIVATE.test(note) && !UNSAFE.test(note)) {
          result.corrections.push(formatDate(clock, row.stamp) + ' ' + note.slice(0, 180));
        }
      }
    } catch { /* 忽略损坏的更正表 */ } finally { db.close(); }
  }

  const nouns = new Set();
  for (const m of query.matchAll(/(?:那|这|哪|一)[把块座只盏封张本辆条碗双件幅枚颗首杯扇片支根串朵个艘间台]([\u4e00-\u9fff])/g)) {
    if (!'是有在就要的还会不你我他她又走去可为当'.includes(m[1])) nouns.add(m[1]);
  }
  const tails = new Set();
  for (const m of query.matchAll(/([\u4e00-\u9fff]{2})(?=后来|最终|最后|去哪|给谁|怎么|在哪|去了|是什么|是不是|还在)/g)) {
    if (!NOISE.has(m[1])) tails.add(m[1]);
  }
  for (const n of nouns) termSet.add(n);
  if (!termSet.size) return result;

  const db = openDb(path, { readonly: true });
  try {
    const termsArr = [...termSet].sort();
    const match = termsArr.slice(0, 48).map(k => '"' + k.replace(/"/g, '""') + '"').join(' OR ');
    let ids;
    try {
      const rows = db.prepare(`SELECT DISTINCT r.id FROM words JOIN pieces p ON words.rowid=p.id JOIN records r ON r.id=p.rid
        WHERE words MATCH ? AND r.lane='owner' AND NOT r.hidden AND r.stamp<=? ORDER BY rank LIMIT 90`).all(match, now);
      ids = [...new Set(rows.map(r => r.id))];
    } catch { return result; }
    // 可选向量召回：dense 表中已编码的记录按余弦相似度补充候选
    const sims = new Map();
    const vector = opts.vector && opts.vector.length ? opts.vector : null;
    const threshold = typeof opts.threshold === 'number' ? opts.threshold : 0.64;
    if (vector) {
      try {
        const dense = db.prepare("SELECT d.rid AS rid, d.vec AS vec FROM dense d JOIN records r ON r.id=d.rid WHERE d.pending=0 AND r.lane='owner' AND NOT r.hidden AND r.stamp<=? ORDER BY d.rid DESC LIMIT 12000").all(now);
        for (const row of dense) {
          if (!row.vec) continue;
          const buf = row.vec;
          const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
          if (bytes.byteLength !== vector.byteLength) continue;
          const vec = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
          let dot = 0;
          for (let k = 0; k < vec.length; k++) dot += vec[k] * vector[k];
          sims.set(row.rid, dot);
        }
        const top = [...sims.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
        for (const [rid, sim] of top) if (sim >= threshold) ids.push(rid);
        ids = [...new Set(ids)];
      } catch { /* 向量表不可用时仅用关键词 */ }
    }
    if (!ids.length) return result;
    const found = db.prepare(`SELECT r.id,r.stamp,r.lane,r.kind,p.label,p.line,p.expiry FROM records r JOIN pieces p ON p.rid=r.id
      WHERE r.id IN (${ids.map(() => '?').join(',')}) ORDER BY r.id DESC,p.id`).all(...ids.sort((a, b) => a - b));
    const prefixes = originalClauses(db, found, now, revisions, SPLIT);
    result.candidates = ids.length;
    const partial = new Set(found.filter(r => r.expiry && r.expiry <= now && sims.has(r.id)).map(r => r.id));
    const counts = new Map();
    for (const row of found) for (const k of terms(row.line).keys()) if (termSet.has(k)) counts.set(k, (counts.get(k) || 0) + 1);
    const requestedDays = spokenDays(query, now, clock);
    const focused = [];
    const anchors = new Set();
    for (const t of termSet) {
      if (t.length !== 2) continue;
      let endsWithFirst = false, startsWithLast = false;
      for (const v of termSet) { if (v !== t && v.endsWith(t[0])) endsWithFirst = true; if (v !== t && v.startsWith(t[1])) startsWithLast = true; }
      if (endsWithFirst && !startsWithLast) anchors.add(t);
    }
    const pool = [];
    const seenRows = new Map();
    for (const row of found) {
      const i = row.id, at = row.stamp, lane = row.lane, kind = row.kind, line = row.line, exp = row.expiry;
      let label = labelFor(line, row.label);
      if (['旧表述记录', RETIRED].includes(label)) continue;
      if (!relevant(label, query)) continue;
      if (exp && exp <= now) continue;
      if (requestedDays.size && QUOTES.has(kind) && !requestedDays.has(dayString(clock, at))) continue;
      const keys = new Set(terms(line).keys());
      const overlap = intersect(termSet, keys);
      for (const n of nouns) if (line.includes(n)) overlap.add(n);
      const sim = partial.has(i) ? 0 : (sims.get(i) || 0);
      if (!explicit && /干什么|做什么|干嘛|做啥|接下来|打算|准备|现在|眼下/.test(query) && now - at > 7200 && !/上次|之前|昨|记得|回忆|那天/.test(query)) {
        const topical = new Set(overlap);
        for (const w of termKeys(TODAY_STOP)) topical.delete(w);
        if (!topical.size) continue;
      }
      if (followUp && now - at > 7200) {
        const distinct = new Set(overlap);
        for (const w of vague) distinct.delete(w);
        const long = [...distinct].some(t => t.length >= 4);
        if (distinct.size < 3 && !long && !(distinct.size >= 2 && sim >= 0.76)) continue;
      }
      if (!overlap.size && (sim < 0.72 || found.filter(f => f.id === i).length > 1)) continue;
      if (!explicit && ![...nouns, ...tails].some(x => overlap.has(x)) && overlap.size === 1 && termSet.size > 5 && ![...overlap].some(t => /^[a-z]{2,}$/i.test(t)) && sim < 0.52 && Math.max(...[...overlap].map(t => t.length)) < 3) continue;
      if ((kind === '对方原话' || kind === '我的原话') && now - at < cooldown && !explicit) continue;
      if (UNSAFE.test(line) || PRIVATE.test(line)) continue;
      let disputed = false;
      for (const rev of revisions) {
        const normLine = compact(line);
        const claimNorm = compact(rev.claim);
        const parts = rev.claim.split(/[，。！？]/).map(s => s.trim()).filter(s => s.length >= 6).map(compact);
        const shared = intersect(bigrams(rev.claim), bigrams(line));
        if ((claimNorm && normLine.includes(claimNorm)) || parts.some(s => s && normLine.includes(s)) || shared.size >= Math.max(4, bigrams(rev.claim).size * 0.56)) {
          disputed = true;
          result.blocked += 1;
          if (rev.note && !UNSAFE.test(rev.note) && !PRIVATE.test(rev.note)) result.corrections.push(formatDate(clock, rev.stamp) + ' ' + rev.note.slice(0, 180));
          break;
        }
      }
      if (disputed) continue;
      let score = 0;
      for (const k of overlap) score += 2 + Math.log((1 + found.length) / (1 + (counts.get(k) || 0)));
      score += sim * 2;
      score += Math.min(1, 16 / Math.max(line.length, 1)) * 0.3;
      score += 0.35 * Math.exp(-(now - at) / 2592000);
      if (overlap.size) {
        const rare = [...overlap].filter(w => w.length === 2 && (counts.get(w) || 0) <= Math.max(2, Math.floor(found.length / 20)));
        let boosted = false;
        for (const word of rare) {
          const j = query.indexOf(word);
          if (j >= 0 && j + 2 < query.length && query.slice(j + 1, j + 3) && overlap.has(query[j + 1]) ) { /* 近似 */ }
          if (j >= 0 && j + 2 < query.length && line.includes(word + query[j + 2])) { score += 9; focused.push([i, line]); boosted = true; break; }
        }
        void boosted;
      }
      if (kind === '我的原话' && /[？?]$/.test(line.trimEnd()) && !explicit) score -= 2;
      if (kind === '对方原话' && lane === 'owner' && /昨天|前天|昨晚|之前|今天|记错|说错/.test(line) && [...overlap].some(t => /^[a-z]{2,}$/i.test(t))) score += 4;
      if (label.startsWith('当时') && !explicit && now - at > 86400) score -= 0.35;
      if (kind === '对方原话' || kind === '我的原话') score += 0.32;
      if ((kind === '我的原话' || kind === '对方原话') && overlap.size) score += 1;
      if (label === '主体更正' && overlap.size) score += 8;
      for (const a of anchors) if (overlap.has(a)) score += 2;
      if ([...tails].some(t => overlap.has(t))) score += 6;
      if ([...nouns].some(n => overlap.has(n))) {
        score += 5;
        if (/谁|归属|去向|哪儿|哪里/.test(query) && /送|给|收下|交付|递|转让|归还|放在/.test(line)) score += 3;
        if (/名|叫|称/.test(query) && /叫|名|称|「|《/.test(line)) score += 3;
      }
      if (line.length > 100 && overlap.size < 2 && !explicit) continue;
      pool.push([score, i, at, lane, kind, label, line]);
      if (!seenRows.has(i)) seenRows.set(i, line);
    }
    let best = 0;
    const chosen = new Set();
    const objects = /(?:把|将)([\u4e00-\u9fff]{2,10}?)(?:送给|送到|交给|交到|交还|归还|借给|带给|递给|留给|转给|寄给|卖给|还给|放到|送出)/g;
    const named = new Set();
    for (const [, line] of focused) for (const m of line.matchAll(objects)) if (query.includes(m[1])) named.add(m[1]);
    const seen = [];
    const { ranked, repeated } = rankPool(pool, query, explicit, clock);
    for (const [score, i, at, lane, kind, label, line] of ranked) {
      const normLine = compact(line);
      if (named.size && label !== '主体更正' && ![...named].some(o => line.includes(o))) {
        const others = [...line.matchAll(objects)].map(m => m[1]);
        if (others.length && others.every(o => !query.includes(o) && o.length >= 3)) continue;
      }
      const identity = QUOTES.has(kind) ? `${lane}|${kind}|${dayString(clock, at)}` : null;
      if (chosen.has(i)) continue;
      let dup = false;
      for (const s of seen) {
        if (identity === s.identity && s.identity !== null && compatible(normLine, s.norm)) {
          const a = bigrams(normLine), b = bigrams(s.norm);
          const shared = intersect(a, b).size;
          if (normLine.includes(s.norm) || s.norm.includes(normLine) || shared > 0.78 * Math.max(a.size, b.size, 2)) { dup = true; break; }
        }
      }
      if (dup) continue;
      if (!explicit && seen.length && score < best * 0.65) break;
      if (!seen.length) best = score;
      chosen.add(i);
      seen.push({ norm: normLine, identity });
      const phase = stage(line, label);
      const proof = phase === '回忆' ? '' : phase;
      let prefixVal = null;
      const pkey = `${i}\u0000${line}`;
      if (prefixes.has(pkey)) {
        const [text, plabel, sep] = prefixes.get(pkey);
        let prow = { source: i, at: formatDate(clock, at), lane, kind: '核验补注', label: plabel, text, proof: stage(text, plabel), prefix: null, repeated: repeated.has(pkey), verified: false };
        if (project(prow, query, false)) prefixVal = [text, plabel, sep];
      }
      result.timeline.push({
        source: i, at: formatDate(clock, at), lane, dated: true,
        kind: label === '主体更正' ? '核验补注' : kind, label, text: line, proof,
        prefix: prefixVal,
        repeated: repeated.has(`${i}\u0000${line}`),
        verified: label !== '主体更正' && (kind === '对方原话' || kind === '我的原话'),
      });
      if (seen.length >= limit) break;
    }
    result.corrections = [...new Set(result.corrections)].slice(0, 2);
    result.timeline.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    return result;
  } finally { db.close(); }
}

function safeReadable(path) { try { return existsSync(path); } catch { return false; } }

/** 渲染证据（book.render 的移植）：给出出处、边界与不确定性，从不输出行为指令。 */
export function render(result, query = '', explicit = false, budget = 1450) {
  const checking = isQuestion(query) || explicit || Boolean(lineageReminder(query));
  const receipt = result.timeline.some(x => x.kind === 'outcome');
  const unconfirmed = [];
  const lines = [...(result.milestones || [])];
  const sources = new Map();
  if (result.settlement_unknown) lines.push('这里的交接记录只确认物品流转，无法判定后续款项是否结清。');
  const ordered = [...result.timeline].sort((a, b) => Number(a.kind !== 'outcome') - Number(b.kind !== 'outcome'));
  for (let r of ordered) {
    if (r.kind === 'outcome') {
      const role = (r.text.startsWith('购入 · ') || r.text.startsWith('穿戴 · ')) ? ' · 操作者为你自己' : '';
      const line = r.at + ' 本人行动回执' + role + ' · ' + r.text;
      lines.push(line); sources.set(line, r); continue;
    }
    let channel = '管理员私聊';
    const kind = r.kind;
    if ([EXTERNAL, CORRECTED].includes(r.label)) channel += '·社区转述，人物仅限原帖';
    else if (kind === '日记' || kind === '旧经历') channel = '本人';
    if (r.label === '主体更正') channel = '核对过的共同经历';
    else if (kind === '日记') channel = '你本人日记·感受不证明外部原因';
    else if (kind === '手记') channel = '你本人写下的手记·不是对方发言';
    else if (r.lane === 'owner' && QUOTES.has(kind)) {
      channel += kind === '对方原话' ? '·说话者为用户，听者是你自己' : '·说话者为你自己，听者是用户';
    }
    if (project(r, query, receipt)) {
      const speaker = { 手记: '你自己的手记', 日记: '你自己的日记', 我的原话: '你自己的发言', 对方原话: '用户私聊发言' }[kind] || kind;
      unconfirmed.push(`#${r.source} ${speaker}`);
      continue;
    }
    r = contextualize(r, query, receipt);
    if (checking) { const note = describe(r); if (note) channel += '·' + note; }
    if (r.proof) {
      channel += '·' + r.proof;
      if (checking) channel += '·' + boundary(r);
      else if (r.proof.startsWith('意向')) channel += '·仅有计划时结果未知';
    } else if (checking && r.kind !== '核验补注') channel += '·' + boundary(r);
    let at = r.at;
    if (kind === '日记') { at = at.length === 10 ? '日记归属日 ' + at : '归属日待核'; channel += '·日期仅归档，不推定发生时刻'; }
    else if (kind === '摘要') { at = '对话起日 ' + at.slice(0, 10); if (r.through) at += ' 至 ' + r.through + '（跨日）'; channel += '·摘要时间不能证明事件日'; }
    else if (kind === '对方原话' || kind === '我的原话') at = '提及 ' + at;
    else if (kind !== '核验补注') at = '记录 ' + at.slice(0, 10);
    if (QUOTES.has(kind)) { const note = calendarNote(r.text, r.at); if (note) channel += '·' + note; }
    else if (hasRelative(r.text) || /刚才|刚刚/.test(r.text)) channel += '·记录日未必是事件日';
    const line = `#${r.source} ${at} ${channel}·${kind}·${r.label} ｜${r.text}`;
    lines.push(line); sources.set(line, r);
  }
  lines.sort((a, b) => Number(a.includes('主体更正')) - Number(b.includes('主体更正')));
  const withCorrections = [...new Set(result.corrections || []), ...lines];
  if (unconfirmed.length) withCorrections.push('【说法存档】' + unconfirmed.join('、') + ' 仅与检索词有关，不能证实问题中的前提。');
  if (!withCorrections.length) return explicit ? (EMPTY) : '';
  const kept = [];
  let used = 0;
  for (const s of withCorrections) { if (used + s.length <= budget) { kept.push(s); used += s.length; } }
  if (unconfirmed.length) {
    const visible = kept.filter(s => sources.has(s)).map(s => sources.get(s));
    if (!visible.length && !(result.corrections || []).length && !(result.milestones || []).length) kept.push(UNRESOLVED);
    else kept.push(UNKNOWN);
  }
  if (receipt && checking) kept.push('【已知范围】只确认回执上列明的动作和字段。动作发生时的环境、感官印象、心理过程及后续去向不在回执里。');
  if (checking && !(result.corrections || []).length && !(result.milestones || []).length) {
    const context = continuation(query, kept.filter(s => sources.has(s)).map(s => sources.get(s)));
    if (context) kept.push('【本次证据范围】' + context);
  }
  return '原话里“我”指说话者，“你”指听者，转述另辨。发言者未必是行动人，提及日未必是发生日。缺证据不等于未发生，不能据此补出经过或原因。自述与打算不能证明已执行，旧习惯、数值、要求不代表现在。更正和本人回执优先，每条只证实所列动作，不证明此后归属、用途或结清。\n' + kept.join('\n');
}

/** 只存两条真实对话原文，每轮送达只存一次。 */
export function delivered(db, bucket, mid, at, incoming, reply, deliveredAt) {
  if (!mid || !incoming || !reply || !bucket) return 0;
  for (const text of [incoming, reply]) {
    if (typeof text !== 'string' || text.length > 16000 || UNSAFE.test(text) || PRIVATE.test(text)) return 0;
  }
  let n = 0;
  for (const [role, text] of [['对方原话', incoming], ['我的原话', reply]]) {
    insert(db, 'turn:' + digest(bucket + '\u0000' + String(mid) + role), 'owner', role === '我的原话' && deliveredAt ? deliveredAt : at, role, text);
    n++;
  }
  return n;
}

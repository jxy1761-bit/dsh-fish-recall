/**
 * 潮笺 · 原话锚点（由 AstrBot 潮笺 anchors.py / evidence.stage 移植）。
 * 解析字面引述与相对日期；只给出说话时间参考，不断言行动是否发生。
 */
import { PRIVATE, EXTERNAL, PERSONAL, RETIRED, CORRECTED, compact, terms, termKeys, safeText, intersect, bigrams, project, lineageRank, isImagine, isQuestion, isQuoteQuery } from './text.js';
import { formatDate, dayString } from './ledger.js';

export const QUOTES = new Set(['我的原话', '对方原话']);
const DAY_WORDS = { 大前天: -3, 大前晚: -3, 前天: -2, 前晚: -2, 昨天: -1, 昨日: -1, 昨晚: -1, 昨夜: -1, 昨早: -1, 今天: 0, 今日: 0, 今晚: 0, 今夜: 0, 今早: 0, 今晨: 0, 明天: 1, 明日: 1, 明晚: 1, 明早: 1, 明晨: 1, 后天: 2, 后晚: 2, 大后天: 3, 大后晚: 3 };
const RELATIVE = new RegExp(Object.keys(DAY_WORDS).sort((a, b) => b.length - a.length).join('|'), 'g');
const NESTED = /[“”「」『』"]|(?:转述|原话|当时说|之前说|[他她你]说|[说写问][：:])/;
const CARRY = /^(?:然后|随后|之后|接着|接下来|再去|她还|吃完|包完|顺便|另外)/;
const DISPUTE = /不是|并非|是[你我他她]|才是|搞错|弄错|记错|说错|认错|反了|弄反|认反|别把|哪[儿里]是/;
const PRONOUN = /我|你|[他她]|用户|对方|本人|别人|谁/;
const CN = '零一二三四五六七八九十两';

export function hasRelative(text) { return new RegExp(RELATIVE.source).test(text); }

function parseDay(stamp) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(stamp);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return null;
  return d;
}
function shiftDay(d, delta) {
  const x = new Date(d.getTime() + delta * 86400000);
  return x.toISOString().slice(0, 10);
}

/** 将原话里的相对日期/时刻映射为发言当天的时间参考。 */
export function calendarNote(text, stamp) {
  if (NESTED.test(text)) return '引文或转述中的人称、日期另核';
  const day = parseDay(stamp);
  if (!day) return hasRelative(text) ? '原话日期待核' : '';
  const refs = [];
  const push = (k, v) => { if (!refs.some(x => x[0] === k)) refs.push([k, v]); };
  for (const m of text.matchAll(new RegExp(RELATIVE.source, 'g'))) push(m[0], shiftDay(day, DAY_WORDS[m[0]]));
  const clock = /(凌晨|清晨|早上|上午|下午|中午|傍晚|晚上|[昨今明][早晨晚夜])?(\d{1,2})(?:[:：](\d{2})|点(半|一刻|三刻|(\d{1,2})分)?)?/g;
  for (const m of text.matchAll(clock)) {
    const [raw, period, hStr, minStr, part] = m;
    let hour = Number(hStr);
    let minute = minStr !== undefined ? Number(minStr) : undefined;
    if (minute === undefined && part) minute = part === '半' ? 30 : part === '一刻' ? 15 : part === '三刻' ? 45 : Number((part.match(/\d+/) || ['0'])[0]);
    if (!period) continue;
    if (period === '下午' && hour >= 1 && hour <= 7) hour += 12;
    else if (period === '晚上' || period === '傍晚' || /[晚夜]$/.test(period)) { if (hour >= 5 && hour <= 11) hour += 12; }
    else if (period === '中午' && (hour === 1 || hour === 2)) hour += 12;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) continue;
    push(raw, `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
  }
  if (refs.length) return '原话时间参考 ' + refs.slice(0, 5).map(([k, v]) => `${k}=${v}`).join('，');
  return /刚才|刚刚/.test(text) ? '按发言时刻理解' : '';
}

/** 仅当直接询问某天的“发言”时限定到那天。 */
export function spokenDays(query, now, clock) {
  const speech = /谁说(?:过|的)?|谁提(?:到|过)|[你我她]说过|[你我她]提过|有谁说|说了什么|聊了什么/.exec(query);
  if (!speech) return new Set();
  const prefix = query.slice(0, speech.index);
  const words = prefix.match(new RegExp(RELATIVE.source, 'g')) || [];
  if (!words.length || RELATIVE_CLEAN(prefix)) return new Set();
  const day = parseDay(dayString(clock, now));
  return new Set(words.map(w => shiftDay(day, DAY_WORDS[w])));
}
function RELATIVE_CLEAN(prefix) {
  return prefix.replace(new RegExp(RELATIVE.source, 'g'), '').replace(/[ ，、和或是还跟在就]/g, '') !== '';
}

/** 当询问“谁说过”时，不因说话者或日期不同而彼此折价。 */
export function rankPool(pool, query, explicit, clock) {
  const { ranked, repeated } = lineageRank(pool, query, explicit);
  if (!repeated.size || !/谁说|谁提|说过|提过|原话|哪天说|聊了什么/.test(query)) return { ranked, repeated };
  const groups = new Map();
  for (const entry of pool) {
    const kind = entry[4], lane = entry[3], at = entry[2];
    const key = QUOTES.has(kind) ? `${lane}|${kind}|${dayString(clock, at)}` : '__none__';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  if (groups.size <= 1) return { ranked, repeated };
  const merged = [];
  for (const g of groups.values()) merged.push(...lineageRank(g, query, explicit).ranked);
  merged.sort((a, b) => (a[0] !== b[0] ? b[0] - a[0] : b[1] - a[1]));
  return { ranked: merged, repeated };
}

/** 从同一句被索引的原话中恢复一个安全的相邻前句。 */
export function originalClauses(db, found, now, revisions, split) {
  const allowed = new Map();
  const candidates = new Set();
  const challenged = new Set();
  for (const rev of revisions) for (const t of bigrams(rev.claim || '')) challenged.add(t);
  for (const row of found) {
    const rid = row.id, kind = row.kind, label = row.label, line = row.line, exp = row.expiry;
    if (!QUOTES.has(kind) || (exp && exp <= now) || ['旧表述记录', '主体更正', RETIRED, CORRECTED, EXTERNAL, PERSONAL].includes(label) || !safeText(line)) continue;
    if (!allowed.has(rid)) allowed.set(rid, new Map());
    allowed.get(rid).set(line, label);
    if (CARRY.test(line)) candidates.add(rid);
  }
  if (!candidates.size) return new Map();
  const context = new Map();
  const ids = [...candidates];
  const rows = db.prepare(`SELECT id,body FROM records WHERE id IN (${ids.map(() => '?').join(',')}) AND NOT hidden AND length(body)<=1200`).all(...ids);
  for (const row of rows) {
    const rid = row.id;
    const clauses = String(row.body).split(split);
    for (let k = 0; k < clauses.length - 1; k++) {
      const prefix = clauses[k], line = clauses[k + 1];
      const label = allowed.get(rid).get(prefix);
      const sep = /[。！]$/.test(prefix) ? '' : '，';
      const body = String(row.body);
      if (!label || !allowed.get(rid).has(line) || !CARRY.test(line) || prefix === line || prefix.length + line.length > 220 || body.split(line).length - 1 !== 1 || !body.includes(prefix + sep + line)) continue;
      const shared = intersect(challenged, bigrams(prefix));
      if (shared.size) continue;
      context.set(`${rid}\u0000${line}`, [prefix, label, sep]);
    }
  }
  return context;
}

export function contextualize(row, query, receipt) {
  if (!row.prefix) return row;
  const [text, label, sep] = row.prefix;
  const prior = { ...row, text, label, proof: stageOf(text, label) };
  if (project(prior, query, receipt)) return row;
  const combined = text + sep + row.text;
  const stage = stageOf(combined, label);
  return { ...row, text: combined, label: stage === '意向' ? '当时意向，履行待核' : row.label, proof: stage !== '回忆' ? stage : (row.proof || '') };
}

import { stage as stageOf } from './text.js';

/** 在争议话题上显示带归属的质疑，绝不作为裁决。 */
export function objection(claim, challenge, stamp, query, clock) {
  if (!safeText(challenge) || challenge.length > 120) return '';
  const subject = DISPUTE.test(challenge) && PRONOUN.test(challenge);
  const dated = hasRelative(challenge) || /上周|上个|[0-9]+月/.test(challenge);
  if (!subject && !dated) return '';
  if (!dated) {
    const common = bigrams('我你他她 你们 咱们 我们 她们 用户 对方 是你 是我 是她 不是 你的 我的 她的 我送 你送 送给 给你 给我 送的 做的 买的 说的 记错 说过 今天 昨天');
    const keys = intersect(bigrams(claim), bigrams(query));
    for (const c of common) keys.delete(c);
    const latin = (claim.match(/[a-zA-Z]{3,}/g) || []).some(w => query.toLowerCase().includes(w.toLowerCase()));
    if (keys.size < 2 && !latin) return '';
  }
  const note = calendarNote(challenge, formatDate(clock, stamp));
  const base = `对方当时质疑（原话，事实待核）${challenge}`;
  return note && base.length + note.length <= 177 ? base + ' · ' + note : base;
}

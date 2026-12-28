/** Scope-bound references. Keep hashes, never store game text in the memory DB. */
import { formatDate, openDb, sha256 } from './ledger.js';
import { safeText } from './text.js';

export function attachReceipts(result, receipts, query, { now, days, clock, path, scope }) {
  const cutoff = now - Math.max(1, Math.min(90, days)) * 86400;
  const additions = [], seen = new Set();
  const db = path && scope ? openDb(path) : null;
  try {
    if (db) {
      db.exec('BEGIN IMMEDIATE');
      db.prepare('DELETE FROM evidence_receipt WHERE stamp<? OR stamp>? OR scope<>?').run(cutoff, now, scope);
      db.prepare("DELETE FROM evidence_edge WHERE key NOT IN (SELECT key FROM evidence_receipt) OR NOT EXISTS (SELECT 1 FROM pieces p JOIN records r ON r.id=p.rid WHERE p.id=evidence_edge.pid AND NOT r.hidden AND (NOT COALESCE(p.expiry,0) OR p.expiry>?) AND p.label NOT IN ('已撤销措辞','旧表述记录'))").run(now);
    }
    for (const r of Array.isArray(receipts) ? receipts.slice(-512).reverse() : []) {
      if (!r || !Number.isFinite(r.stamp) || r.stamp > now || r.stamp < cutoff || (r.scope && r.scope !== scope)) continue;
      const {kind, item, id, amount} = r;
      if (!['购入','工资','车费'].includes(kind) || typeof id !== 'string' || !id || id.length > 256 || seen.has(id)) continue;
      if (typeof item !== 'string' || (item && (item.length > 36 || !safeText(item))) || !((item && query.includes(item)) || query.includes(kind) || (kind==='购入' && /买了什么|买过什么|买了哪些|买过哪些/.test(query)))) continue;
      seen.add(id);
      const key = sha256(id);
      let text = kind + (item ? ' · ' + item : '');
      if (kind === '购入' && Number.isSafeInteger(r.qty) && r.qty > 1 && r.qty <= 999999) text += ' ×' + r.qty;
      if (Number.isInteger(amount) && amount > 0 && amount <= 999999999) text += ' · ' + amount + '贝';
      if (db) {
        db.prepare('INSERT OR REPLACE INTO evidence_receipt VALUES(?,?,?,?,?)').run(key,r.stamp,kind,sha256(text),scope);
        db.prepare('DELETE FROM evidence_edge WHERE key=?').run(key);
        if (item) {
          const rows = db.prepare("SELECT p.id,p.line FROM pieces p JOIN records r ON r.id=p.rid WHERE NOT r.hidden AND r.lane='owner' AND r.stamp BETWEEN ? AND ? AND instr(p.line,?)>0 AND (NOT COALESCE(p.expiry,0) OR p.expiry>?) AND p.label NOT IN ('已撤销措辞','旧表述记录') ORDER BY abs(r.stamp-?),p.id LIMIT 32").all(r.stamp-172800,Math.min(now,r.stamp+172800),item,now,r.stamp);
          for (const row of rows) if (safeText(row.line)) db.prepare('INSERT OR IGNORE INTO evidence_edge VALUES(?,?,?)').run(row.id,key,sha256(row.line));
        }
      }
      additions.push({source:'回执'+key.slice(0,6),at:formatDate(clock,r.stamp),lane:'owner',dated:true,kind:'outcome',label:'本人行动回执',text,proof:'',prefix:null,repeated:false,verified:true});
      if (additions.length === 3) break;
    }
    db?.exec('COMMIT');
  } finally { db?.close(); }
  result.timeline.push(...additions);
  return additions.length;
}


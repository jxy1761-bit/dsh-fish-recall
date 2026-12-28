/**
 * 潮笺 · 纪念日（由 AstrBot 潮笺 anniversaries.py 移植）。
 * 只回答管理员登记的日期事实：角色生日与相识日期。
 */
import { formatDate } from './ledger.js';

function parseIsoDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y, mo, d, iso: `${m[1]}-${m[2]}-${m[3]}` };
}
function addDaysIso(iso, days) {
  const [y, mo, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
const BIRTHDAY_Q = /你(?:自己|本人)?(?:的|是|今年|现在|已经)?(?:生日|几岁|满月|多大|哪天出生|什么时候出生)/;
const MET_Q = /相识纪念日|(?:我们|咱们|我和你|你和我).{0,10}(?:认识|相识|第一次见面)/;
const DENY = /[“「『]|原话|转发|代写|转述|生日祝福|生日礼物|生日蛋糕/;

export function renderCalendar(calendar, query, now, clock) {
  const out = {};
  const today = formatDate(clock, now).slice(0, 10);
  const cal = calendar || {};
  if (cal.enabled !== true) return { text: '', dates: null };
  const birthday = parseIsoDate(cal.birthday);
  const met = parseIsoDate(cal.met);
  const dates = {};
  for (const [key, day] of [['birthday', birthday], ['met', met]]) {
    dates[key] = day && day.iso <= today ? day.iso : '';
  }
  dates.today = today;
  if (query && !DENY.test(query)) {
    const lines = [];
    if (BIRTHDAY_Q.test(query) && birthday && birthday.iso <= today) {
      const y = birthday.y + (birthday.mo === 12 ? 1 : 0);
      const month = (birthday.mo % 12) + 1;
      const lastDay = new Date(Date.UTC(y, month, 0)).getUTCDate();
      const milestone = `${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(birthday.d, lastDay)).padStart(2, '0')}`;
      lines.push(`角色出生于 ${birthday.iso}，满月日为 ${milestone}。`);
    }
    if (MET_Q.test(query) && met && met.iso <= today) lines.push(`相识日期为 ${met.iso}。`);
    if (lines.length) return { text: `【管理员登记的日期，今天为 ${today}】` + lines.join(''), dates };
  }
  return { text: '', dates };
}

export { addDaysIso };

// Small pure helpers: money, dates, months, schedules, phone links.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAYS_LONG = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };

/** HTML-escapes anything for innerHTML. */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 25000 -> "₹25,000"; blank stays blank. */
export function rupees(v) {
  if (v === '' || v === null || v === undefined || !isFinite(Number(v))) return '';
  return `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

const pad = (n) => String(n).padStart(2, '0');

/** Today in this phone's time zone, "2026-12-19". */
export function todayIso(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "2026-12" */
export function thisMonth(d = new Date()) {
  return todayIso(d).slice(0, 7);
}

export function monthAdd(ym, n) {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1 + n;
  const yy = y + Math.floor(m / 12);
  return `${yy}-${pad(((m % 12) + 12) % 12 + 1)}`;
}

/** Inclusive list of months a..b. */
export function monthRange(a, b) {
  const out = [];
  for (let m = a; m <= b && out.length < 600; m = monthAdd(m, 1)) out.push(m);
  return out;
}

export const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));

/** "2026-12" -> "Dec 2026" */
export function monthLabel(ym) {
  return isMonth(ym) ? `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : '';
}

/** "2026-12" -> "December 2026" */
export function monthLong(ym) {
  return isMonth(ym) ? `${MONTHS_LONG[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : '';
}

/** ["2026-11","2026-12"] -> "November and December 2026"; across years "December 2026 and January 2027". */
export function monthsJoin(list) {
  const sorted = [...list].sort();
  if (!sorted.length) return '';
  const sameYear = new Set(sorted.map((m) => m.slice(0, 4))).size === 1;
  const names = sorted.map((m) => (sameYear ? MONTHS_LONG[Number(m.slice(5, 7)) - 1] : monthLong(m)));
  const text = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return sameYear ? `${text} ${sorted[0].slice(0, 4)}` : text;
}

/** ["2026-07","2026-08","2026-09","2026-11"] -> "Jul–Sep, Nov 2026" style, short and readable. */
export function monthList(list) {
  if (!list.length) return '';
  const runs = [];
  for (const m of list) {
    const last = runs[runs.length - 1];
    if (last && monthAdd(last[1], 1) === m) last[1] = m;
    else runs.push([m, m]);
  }
  const years = new Set(list.map((m) => m.slice(0, 4)));
  const one = (m) => (years.size === 1 ? MONTHS_LONG[Number(m.slice(5, 7)) - 1].slice(0, 3) : monthLabel(m));
  const text = runs.map(([a, b]) => (a === b ? one(a) : `${one(a)}–${one(b)}`)).join(', ');
  return years.size === 1 ? `${text} ${[...years][0]}` : text;
}

/** "2026-12-03" -> "3 Dec" (adds the year when it isn't this year). */
export function dateShort(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return '';
  const y = iso.slice(0, 4);
  const s = `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
  return y === todayIso().slice(0, 4) ? s : `${s} ${y}`;
}

/** "2026-12-19" + n days. */
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return todayIso(new Date(y, m - 1, d + n));
}

/** "Mon" for a date ISO string. */
export function weekdayOfIso(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return weekdayOf(new Date(y, m - 1, d));
}

/** "2026-12-21" -> "Monday 21 Dec" */
export function dateLong(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return '';
  return `${weekdayLong(weekdayOfIso(iso))} ${dateShort(iso)}`;
}

/** "Mon" for a Date. */
export function weekdayOf(d = new Date()) {
  return WEEKDAYS[(d.getDay() + 6) % 7];
}

export const weekdayLong = (wd) => WEEKDAYS_LONG[wd] || wd;

/** "19:00" -> "7 pm", "17:30" -> "5:30 pm". */
export function time12(t) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(t || ''));
  if (!m) return '';
  const h = Number(m[1]);
  const suffix = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 || 12;
  return m[2] === '00' ? `${h12} ${suffix}` : `${h12}:${m[2]} ${suffix}`;
}

// ---------- schedules: "Mon 17:00-18:30, Thu 17:00-18:30" ----------

const SLOT = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{2}:\d{2})(?:-(\d{2}:\d{2}))?$/;

/** Text -> [{ day, start, end }], skipping anything unreadable. */
export function parseSchedule(text) {
  return String(text || '').split(/[,;\n]+/).map((s) => SLOT.exec(s.trim())).filter(Boolean)
    .map((m) => ({ day: m[1], start: m[2], end: m[3] || '' }));
}

export function formatSchedule(slots) {
  return slots.filter((s) => s.day && s.start)
    .sort((a, b) => WEEKDAYS.indexOf(a.day) - WEEKDAYS.indexOf(b.day) || a.start.localeCompare(b.start))
    .map((s) => `${s.day} ${s.start}${s.end ? `-${s.end}` : ''}`).join(', ');
}

/** "5–6:30 pm" */
export function slotTime(s) {
  if (!s.end) return time12(s.start);
  const a = time12(s.start), b = time12(s.end);
  const sameHalf = a.slice(-2) === b.slice(-2);
  return `${sameHalf ? a.slice(0, -3) : a}–${b}`;
}

/** "Mon, Thu · 5–6:30 pm" when every slot has the same time, else "Mon 5 pm, Thu 6 pm". */
export function scheduleSummary(text) {
  const slots = parseSchedule(text);
  if (!slots.length) return '';
  const times = new Set(slots.map(slotTime));
  if (times.size === 1) return `${slots.map((s) => s.day).join(', ')} · ${[...times][0]}`;
  return slots.map((s) => `${s.day} ${slotTime(s)}`).join(', ');
}

// ---------- phones and WhatsApp ----------

export const phoneDigits = (p) => String(p || '').replace(/\D/g, '');

/** tel: link, keeping a leading + */
export function telHref(phone) {
  const s = String(phone || '').trim();
  return `tel:${s.startsWith('+') ? '+' : ''}${phoneDigits(s)}`;
}

/** WhatsApp wants the full international number with no + or leading 0. */
export function waNumber(phone) {
  let d = phoneDigits(phone);
  if (!d) return '';
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d;
}

/** A chat with one person, message typed in. */
export function waToPerson(phone, text) {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : '';
}

/** WhatsApp's own chat picker, message typed in: pick the group there. */
export function waPicker(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Fills {placeholders}. A known one with no value (a fee not set yet) becomes
 * empty: the "()" it leaves goes too, and a "Label: {x}" line with nothing
 * after the colon is dropped. Unknown names stay as typed.
 */
export function fillTemplate(text, values) {
  const blank = (k) => k in values && (values[k] === '' || values[k] === null || values[k] === undefined);
  return String(text || '').split('\n')
    .filter((line) => !(/:\s*\{(\w+)\}\s*$/.test(line) && blank(/\{(\w+)\}\s*$/.exec(line)[1])))
    .map((line) => line
      .replace(/\{(\w+)\}/g, (all, k) => (k in values ? String(values[k] ?? '') : all))
      .replace(/ ?\(\s*\)/g, '')
      .replace(/ {2,}/g, ' '))
    .join('\n');
}

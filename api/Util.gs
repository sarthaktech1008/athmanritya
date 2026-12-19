/**
 * Shared helpers. All .gs files share one global namespace, so every
 * function here is prefixed util_.
 */

/** Serialises x as a JSON response. Never return a bare string or HtmlOutput. */
function util_json(x) {
  return ContentService
    .createTextOutput(JSON.stringify(x))
    .setMimeType(ContentService.MimeType.JSON);
}

/** A failed response the app can show as-is. */
function util_error(code, message) {
  return util_json({ ok: false, error: code, message: message });
}

/** Throws an error doPost turns into { ok:false, error: code, message }. */
function util_fail(code, message) {
  const err = new Error(message);
  err.code = code;
  throw err;
}

function util_tz() {
  return PropertiesService.getScriptProperties().getProperty('APP_TIMEZONE') || 'Asia/Kolkata';
}

const UTIL_ID8 = /^[0-9a-f]{8}$/;
const UTIL_ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UTIL_MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const UTIL_SLOT = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (([01]\d|2[0-3]):[0-5]\d)(?:-(([01]\d|2[0-3]):[0-5]\d))?$/;

/** Any incoming value as trimmed text, capped. Objects and arrays become ''. */
function util_text(v, max) {
  if (v === null || v === undefined || typeof v === 'object') return '';
  return String(v).trim().slice(0, max || 500);
}

/** '' for blank (blank is not zero), a non-negative number, or null if invalid. */
function util_money(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[₹,\s]/g, ''));
  if (!isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/** "2026-07-02" -> Date at midnight in the script time zone, or null. */
function util_dateFromIso(s) {
  const m = UTIL_ISO_DATE.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
  return d;
}

/** A date cell -> "yyyy-MM-dd". Hand-typed ISO text passes through. */
function util_isoDate(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  const s = String(v || '').trim();
  return UTIL_ISO_DATE.test(s) ? s : '';
}

/** A month cell -> "yyyy-MM". Sheets turns a hand-typed "2026-07" into a Date; undo that. */
function util_monthCell(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM');
  const s = String(v || '').trim();
  return UTIL_MONTH.test(s) ? s : '';
}

/** A timestamp cell -> ISO 8601 with offset. */
function util_isoTimestamp(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, "yyyy-MM-dd'T'HH:mm:ssXXX");
  return String(v || '');
}

/** A number cell -> number, or '' when blank. */
function util_numberCell(v) {
  if (typeof v === 'number') return v;
  const s = String(v === null || v === undefined ? '' : v).replace(/[₹,\s]/g, '');
  return s !== '' && isFinite(Number(s)) ? Number(s) : '';
}

/** TRUE, 'TRUE', 'yes', 1 -> true. */
function util_boolCell(v) {
  if (typeof v === 'boolean') return v;
  return /^(true|yes|y|1)$/i.test(String(v || '').trim());
}

/** An 8-char id for rows typed into the sheet by hand. */
function util_shortId() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 8);
}

/**
 * "Mon 17:00-18:30, thu 5:00 - 6:30" style text -> canonical
 * "Mon 17:00-18:30, Thu 05:00-06:30", or null if any slot is unreadable.
 */
function util_schedule(v) {
  const s = util_text(v, 500);
  if (!s) return '';
  const out = [];
  const parts = s.split(/[,;\n]+/);
  for (let i = 0; i < parts.length; i++) {
    let p = parts[i].trim().replace(/\s*-\s*/, '-').replace(/\s+/g, ' ');
    if (!p) continue;
    p = p.charAt(0).toUpperCase() + p.slice(1, 3).toLowerCase() + p.slice(3);
    p = p.replace(/\b(\d):/g, '0$1:');
    if (!UTIL_SLOT.test(p)) return null;
    out.push(p);
  }
  return out.join(', ');
}

/** "2026-10, 2027-05" -> canonical sorted list text, or null if unreadable. */
function util_months(v) {
  const s = util_text(v, 500);
  if (!s) return '';
  const list = s.split(/[,;\s]+/).filter(Boolean);
  for (let i = 0; i < list.length; i++) if (!UTIL_MONTH.test(list[i])) return null;
  return list.filter(function (m, i) { return list.indexOf(m) === i; }).sort().join(', ');
}

/**
 * Resolves a passcode to 'owner', 'user', or null.
 * An unset Script Property never matches, so a blank passcode can never
 * get in on a half-configured project.
 */
function util_requireAccess(passcode) {
  if (typeof passcode !== 'string' || passcode.trim() === '') return null;
  const given = passcode.trim();
  const props = PropertiesService.getScriptProperties();
  const owner = props.getProperty('OWNER_PASSCODE');
  const user = props.getProperty('USER_PASSCODE');
  if (owner && given === owner) return 'owner';
  if (user && given === user) return 'user';
  return null;
}

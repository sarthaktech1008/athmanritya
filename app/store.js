// The phone's copy of the register, and syncing it with the Sheet.
//
// Everything lives in ONE localStorage key as one JSON blob, read, changed and
// written back whole, so a save can never half-happen. Every localStorage call
// is wrapped: it can throw (private browsing, storage pressure), and a throw
// must never lose what she just tapped.
//
// Every record has an 8-hex id made HERE, so a record created offline already
// has its final id. Saves are local and instant; sync() runs in the background.

// The Apps Script /exec URL of the ONE long-lived deployment. Never create a
// second deployment: a new one mints a new URL and the app would silently
// sync nothing. Update the existing deployment instead:
//   clasp update-deployment AKfycbyKKgbcaXbUnrWFci75Ml9-Xeoh0DvBP7LDhKTMWVP5PM3DyOHaVgBbSPjHbYBOM1xh -V <n> -d "..."
export const API_URL = 'https://script.google.com/macros/s/AKfycbyKKgbcaXbUnrWFci75Ml9-Xeoh0DvBP7LDhKTMWVP5PM3DyOHaVgBbSPjHbYBOM1xh/exec';

const PASSCODE_KEY = 'nritya.passcode';
const ROLE_KEY = 'nritya.role';
const STORE_KEY = 'nritya.store.v1';

export const TYPES = {
  classes: 'class_id',
  students: 'student_id',
  payments: 'payment_id',
  teachers: 'teacher_id',
  covers: 'cover_id',
  sessions: 'session_id',
  templates: 'template_id',
};
const TYPE_NAMES = Object.keys(TYPES);

// ---------- session ----------

function readKey(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch (err) {
    console.error('localStorage read failed', err);
    return '';
  }
}

function writeKey(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    console.error('localStorage write failed', err);
    return false;
  }
}

export const getPasscode = () => readKey(PASSCODE_KEY);
export const getRole = () => readKey(ROLE_KEY);
export const isOwner = () => getRole() === 'owner';

export function setSession(passcode, role) {
  return writeKey(PASSCODE_KEY, passcode) && writeKey(ROLE_KEY, role);
}

/** Signs this phone out. Unsynced changes are kept: the next passcode pushes them. */
export function clearSession() {
  try {
    localStorage.removeItem(PASSCODE_KEY);
    localStorage.removeItem(ROLE_KEY);
  } catch (err) {
    console.error('localStorage remove failed', err);
  }
}

// ---------- the store ----------

function emptyState() {
  const s = { deleted: {}, syncedAt: null };
  for (const t of TYPE_NAMES) {
    s[t] = {};
    s.deleted[t] = [];
  }
  return s;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return emptyState();
    const s = Object.assign(emptyState(), JSON.parse(raw));
    s.deleted = Object.assign(emptyState().deleted, s.deleted);
    return s;
  } catch (err) {
    console.error('Could not read the local register', err);
    return emptyState();
  }
}

let state = loadState();

/** Writes the whole next state. Only adopts it if the write succeeded. */
function commit(next) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch (err) {
    console.error('Could not save the local register', err);
    return false;
  }
  state = next;
  return true;
}

const clone = (x) => JSON.parse(JSON.stringify(x));

export function newId() {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

// ---------- reads ----------

export const hasData = () => Boolean(state.syncedAt) || Object.keys(state.classes).length > 0;
export const syncedAt = () => state.syncedAt;

export function list(type) {
  return Object.values(state[type]);
}

export function get(type, id) {
  return state[type][id] || null;
}

const byOrder = (a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0) || String(a.name).localeCompare(String(b.name));
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' });

/** Classes in display order (active first). */
export function listClasses({ includeInactive = true } = {}) {
  return list('classes')
    .filter((c) => includeInactive || c.active !== false)
    .sort((a, b) => (a.active === false) - (b.active === false) || byOrder(a, b));
}

/** Students of a class, by name. current: not left by this month. */
export function studentsOf(classId) {
  return list('students').filter((s) => s.class_id === classId).sort(byName);
}

export function listTemplates(use) {
  return list('templates').filter((t) => !use || t.use === use).sort(byOrder);
}

export const listTeachers = () => list('teachers').sort(byName);

/** Covers on or after a date (default: all), soonest first. */
/** Covers, by date. A class's list includes "all classes" handovers; from matches a handover still running. */
export function listCovers({ classId, teacherId, from } = {}) {
  return list('covers')
    .filter((c) => (!classId || c.class_id === classId || !c.class_id) && (!teacherId || c.teacher_id === teacherId)
      && (!from || (c.end_date || c.date) >= from))
    .sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time));
}

/** One-off timetable changes, by date order. Matches the new date or, for cancel/move, the original one. */
export function listSessions({ classId, studentId, from } = {}) {
  const when = (x) => (x.change === 'cancel' ? x.from_date : x.date) || '';
  return list('sessions')
    .filter((x) => (!classId || x.class_id === classId) && (!studentId || x.student_id === studentId)
      && (!from || when(x) >= from || (x.from_date || '') >= from))
    .sort((a, b) => (when(a) + (a.start_time || a.from_time)).localeCompare(when(b) + (b.start_time || b.from_time)));
}

export function paymentsOf(studentId) {
  return list('payments').filter((p) => p.student_id === studentId).sort((a, b) => a.month.localeCompare(b.month));
}

export function pendingCount() {
  let n = 0;
  for (const t of TYPE_NAMES) {
    n += Object.values(state[t]).filter((r) => r._dirty).length;
    n += state.deleted[t].length;
  }
  return n;
}

// ---------- writes: local, instant, then sync in the background ----------

/** Saves one record (creating or replacing it) and queues it for the sheet. */
export function save(type, record) {
  const key = TYPES[type];
  const next = clone(state);
  const id = record[key] || newId();
  const prev = next[type][id];
  const { _error, ...clean } = record;
  next[type][id] = { ...clean, [key]: id, _dirty: true, _rev: (prev?._rev || 0) + 1 };
  next.deleted[type] = next.deleted[type].filter((x) => x !== id);
  if (!commit(next)) return null;
  sync();
  return next[type][id];
}

/** Saves several records at once (one write, one sync). items: [[type, record], ...] */
export function saveMany(items) {
  const next = clone(state);
  for (const [type, record] of items) {
    const key = TYPES[type];
    const id = record[key] || newId();
    const prev = next[type][id];
    const { _error, ...clean } = record;
    next[type][id] = { ...clean, [key]: id, _dirty: true, _rev: (prev?._rev || 0) + 1 };
  }
  if (!commit(next)) return false;
  sync();
  return true;
}

/** Removes a record here and queues the deletion for the sheet. */
export function remove(type, id) {
  const next = clone(state);
  delete next[type][id];
  if (type === 'students') {
    for (const p of Object.values(next.payments)) if (p.student_id === id) delete next.payments[p.payment_id];
  }
  if (!next.deleted[type].includes(id)) next.deleted[type].push(id);
  if (!commit(next)) return false;
  sync();
  return true;
}

// ---------- network ----------

/**
 * POST to the endpoint. Content-Type MUST be text/plain and there must be NO
 * other headers: anything else triggers a CORS preflight Apps Script cannot answer.
 */
export async function callApi(op, payload = {}) {
  if (!/^https?:\/\//.test(API_URL)) throw new Error('The app is not connected to a sheet yet (API_URL is not set).');
  const body = JSON.stringify({ ...payload, op, passcode: payload.passcode ?? getPasscode() });
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
    redirect: 'follow',
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`The server did not return JSON (HTTP ${res.status}).`);
  }
}

// ---------- sync ----------

const listeners = new Set();
let status = { phase: 'idle', message: '', notices: [] };
let inFlight = null;
let again = false;

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getStatus() {
  return { ...status, pending: pendingCount() };
}

function emit(patch) {
  status = { ...status, ...patch };
  const s = getStatus();
  listeners.forEach((fn) => fn(s));
}

export function dismissNotices() {
  emit({ notices: [] });
}

/** Pushes pending changes (or pulls if there are none). Safe to call any time. */
export function sync() {
  if (!getPasscode()) return Promise.resolve();
  if (inFlight) {
    again = true;
    return inFlight;
  }
  inFlight = runSync().finally(() => {
    inFlight = null;
    if (again) {
      again = false;
      sync();
    }
  });
  return inFlight;
}

// Errors that retrying cannot fix: wait for a person instead.
const FATAL = new Set(['bad_passcode', 'forbidden', 'bad_request']);
const OFFLINE = 'No connection. Everything is saved on this phone.';

async function runSync() {
  // No signal: don't even try. Saved work stays pending and goes on 'online'.
  if (navigator.onLine === false) {
    emit({ phase: 'offline', message: OFFLINE });
    scheduleRetry();
    return;
  }
  emit({ phase: 'syncing', message: '' });

  const strip = ({ _dirty, _rev, _error, ...rest }) => rest;
  const payload = { deleted: {} };
  const sentRevs = {};
  const sentDeleted = {};
  let anything = false;
  for (const t of TYPE_NAMES) {
    const dirty = Object.values(state[t]).filter((r) => r._dirty);
    payload[t] = dirty.map(strip);
    dirty.forEach((r) => { sentRevs[`${t}:${r[TYPES[t]]}`] = r._rev; });
    payload.deleted[t] = [...state.deleted[t]];
    sentDeleted[t] = [...state.deleted[t]];
    if (dirty.length || state.deleted[t].length) anything = true;
  }

  let res;
  try {
    res = await callApi(anything ? 'push' : 'pull', anything ? payload : {});
  } catch (err) {
    // Network trouble (bad signal mid-request) is normal on the move: show it
    // as offline, not as a failure. Keep everything and try again later.
    console.warn('Sync could not reach the sheet', err);
    emit({ phase: 'offline', message: `${OFFLINE} (${err.message})` });
    scheduleRetry();
    return;
  }

  if (!res.ok) {
    emit({ phase: 'error', message: res.message || 'The server refused the sync.' });
    if (!FATAL.has(res.error)) scheduleRetry();
    return;
  }

  resetRetry();
  const notices = applyServer(res, sentRevs, sentDeleted);
  emit({ phase: 'idle', message: '', notices: [...status.notices, ...notices] });
}

/**
 * Takes the server's full state as the truth, then lays back on top anything
 * local the server hasn't got yet: edits made while the request was in flight,
 * and records it rejected (kept here, with the reason, so nothing typed is lost).
 */
function applyServer(res, sentRevs, sentDeleted) {
  const next = clone(state);
  const notices = [];
  const rejected = {};
  for (const r of res.rejected || []) {
    rejected[`${r.type}:${r.id}`] = r.message;
    notices.push(r.message);
  }

  for (const t of TYPE_NAMES) {
    const key = TYPES[t];
    const fresh = {};
    (res[t] || []).forEach((r) => { fresh[r[key]] = r; });

    for (const r of Object.values(next[t])) {
      const k = `${t}:${r[key]}`;
      const changedSince = r._dirty && sentRevs[k] !== r._rev;
      if (changedSince) fresh[r[key]] = r;
      else if (rejected[k] && !fresh[r[key]] && sentRevs[k] !== undefined) {
        fresh[r[key]] = { ...r, _dirty: false, _error: rejected[k] };
      }
    }

    // Deletions made while in flight still apply.
    const stillDeleted = next.deleted[t].filter((id) => !sentDeleted[t].includes(id));
    for (const id of stillDeleted) delete fresh[id];
    next.deleted[t] = stillDeleted;
    next[t] = fresh;
  }
  // A student deleted while in flight takes their payments with them.
  for (const p of Object.values(next.payments)) {
    if (next.deleted.students.includes(p.student_id)) delete next.payments[p.payment_id];
  }
  next.syncedAt = new Date().toISOString();

  if (!commit(next)) notices.push('Synced, but this phone could not store the result.');
  return notices;
}

// ---------- automatic sync: open, online, back to foreground, backoff ----------

const RETRY_STEPS = [5, 15, 30, 60, 120, 300]; // seconds, then stays at 5 minutes
let retryTimer = null;
let retryIndex = 0;

function scheduleRetry() {
  if (retryTimer || !pendingCount()) return;
  const delay = RETRY_STEPS[Math.min(retryIndex, RETRY_STEPS.length - 1)] * 1000;
  retryIndex += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    sync();
  }, delay);
}

function resetRetry() {
  retryIndex = 0;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

let autoStarted = false;

/** Call once after sign-in. Wires the sync triggers and asks for persistent storage. */
export function startAutoSync() {
  if (autoStarted) return;
  autoStarted = true;

  window.addEventListener('online', () => {
    resetRetry();
    sync();
  });
  window.addEventListener('offline', () => emit({ phase: 'offline', message: OFFLINE }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync();
  });

  // Android can evict localStorage under storage pressure; here that is real
  // data loss, so ask once for persistent storage and log the answer.
  try {
    if (navigator.storage && navigator.storage.persist && !localStorage.getItem('nritya.persistAsked')) {
      localStorage.setItem('nritya.persistAsked', '1');
      navigator.storage.persist().then((granted) => console.log('Persistent storage granted:', granted));
    }
  } catch (err) {
    console.error('Could not request persistent storage', err);
  }
}

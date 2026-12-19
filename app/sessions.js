// One-off changes to the timetable ("sessions"): an extra class, a class
// cancelled, or a class moved to another day or time. The weekly timetable on
// each class (and each individual student) never changes for these; a session
// record says what is different on one date. Removing it undoes the change.
//
//   change   extra: date/start_time/end_time say when
//            cancel: from_date/from_time name the regular class called off
//            move: from_date/from_time -> date/start_time/end_time
//   student_id is set for an individual student's class, '' for a group.

import * as store from './store.js';
import { render, toast, slotsOn, stateText } from './views.js';
import { coverFor, teacherName, coverDays } from './teachers.js';
import {
  esc, todayIso, addDays, dateLong, dateShort, time12, slotTime, parseSchedule, waToPerson, telHref,
} from './format.js';

const back = (fallback) => (history.length > 1 ? history.back() : location.replace(fallback));
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const isTime = (v) => /^\d{2}:\d{2}$/.test(v || '');
const calendarOf = (date) => `#/calendar/${date.slice(0, 7)}/${date}`;

function showError(form, msg) {
  const el = form.querySelector('.form-error');
  el.textContent = msg;
  el.hidden = !msg;
}

/** "17:30" + 60 -> "18:30" (stops at 23:59). */
function addMinutes(t, n) {
  if (!isTime(t)) return '';
  const [h, m] = t.split(':').map(Number);
  const total = Math.min(h * 60 + m + n, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
const minutes = (t) => (isTime(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);

/** The WhatsApp text telling the group (or the student) about a change. */
function changeMessage(s) {
  const x = s.session;
  const cls = store.get('classes', s.classId);
  const name = s.studentId ? 'dance' : cls?.name || 'dance';
  const when = (d, a, b) => `${dateLong(d)}${a ? `, ${slotTime({ start: a, end: b })}` : ''}`;
  if (s.state === 'cancelled') {
    return `Namaste 🙏\nThere will be no ${name} class on ${when(x.from_date, x.from_time, s.end)}.${x.notes ? `\n${x.notes}` : ''}\nSee you at the next class.`;
  }
  if (s.state === 'moved' || s.state === 'moved-here') {
    return `Namaste 🙏\nThe ${name} class on ${dateLong(x.from_date)} is moved to ${when(x.date, x.start_time, x.end_time)}.${x.notes ? `\n${x.notes}` : ''}\nThank you!`;
  }
  if (s.state === 'extra') {
    return `Namaste 🙏\nThere will be an extra ${name} class on ${when(x.date, x.start_time, x.end_time)}.${x.notes ? `\n${x.notes}` : ''}\nThank you!`;
  }
  return '';
}

/** A list row for a class change, on a class or student page. */
export function sessionRow(x) {
  const st = x.student_id ? store.get('students', x.student_id) : null;
  const cls = store.get('classes', x.class_id);
  const what = st?.name || cls?.name || 'Class';
  let line;
  if (x.change === 'cancel') line = `${dateLong(x.from_date)}${x.from_time ? ` · ${time12(x.from_time)}` : ''} · <strong>cancelled</strong>`;
  else if (x.change === 'move') line = `${dateShort(x.from_date)} → <strong>${esc(dateLong(x.date))} · ${esc(slotTime({ start: x.start_time, end: x.end_time }))}</strong>`;
  else line = `<strong>Extra</strong> · ${esc(dateLong(x.date))} · ${esc(slotTime({ start: x.start_time, end: x.end_time }))}`;
  const date = x.change === 'cancel' ? x.from_date : x.date;
  const time = x.change === 'cancel' ? x.from_time : x.start_time;
  const q = new URLSearchParams({ d: date, c: x.class_id, t: time, x: x.session_id });
  if (x.student_id) q.set('s', x.student_id);
  return `<li class="student-item"><a class="student-row" href="#/slot?${q}">
    <span class="name">${line}</span><span class="hint">${esc(what)}${x.notes ? ` · ${esc(x.notes)}` : ''}</span></a></li>`;
}

/** Upcoming changes as a section, or ''. */
export function sessionSection(title, list) {
  return list.length ? `${title ? `<h3 class="section">${esc(title)}</h3>` : ''}<ul class="students">${list.map(sessionRow).join('')}</ul>` : '';
}

// ---------- one class on one date ----------

/** #/slot?d=&c=&t=[&s=][&x=]: what she can do with this class on this day. */
export function renderSlot(query) {
  const date = query.get('d') || '';
  const classId = query.get('c') || '';
  const studentId = query.get('s') || '';
  const time = query.get('t') || '';
  const sid = query.get('x') || '';
  if (!isDate(date)) return render('<p class="empty">That class is not on this phone.</p>');
  const slots = slotsOn(date);
  const s = (sid && slots.find((x) => x.session?.session_id === sid))
    || slots.find((x) => x.classId === classId && x.studentId === studentId && x.start === time && (!sid || !x.session));
  if (!s) {
    return render(`<a class="back" href="${calendarOf(date)}">‹ ${esc(dateLong(date))}</a>
      <p class="empty">That class is no longer on ${esc(dateLong(date))}. It may have been moved or removed.</p>`);
  }
  const cls = store.get('classes', s.classId);
  const st = s.studentId ? store.get('students', s.studentId) : null;
  const x = s.session;
  const tell = s.state ? changeMessage(s) : '';
  const tellBtn = !tell ? '' : st
    ? (st.phone ? `<a class="button secondary" href="${esc(waToPerson(st.phone, tell))}" target="_blank" rel="noopener">💬 Tell ${esc(st.name.split(' ')[0])} on WhatsApp</a>` : '')
    : `<a class="button secondary" href="#/message/${s.classId}?text=${encodeURIComponent(tell)}">💬 Tell the group</a>`;

  const moveQ = new URLSearchParams({ k: 'move', c: s.classId, fd: date, ft: s.start, fe: s.end || '' });
  if (s.studentId) moveQ.set('s', s.studentId);

  let actions;
  if (s.state === 'cancelled' || s.state === 'moved') {
    actions = `
      ${tellBtn}
      ${s.state === 'moved' ? `<a class="button secondary" href="#/session/${x.session_id}">Change the new day or time</a>` : ''}
      <button type="button" class="secondary" data-act="restore">↩︎ ${s.state === 'cancelled' ? 'Bring this class back' : 'Undo the move'}</button>`;
  } else if (x) {
    actions = `
      ${tellBtn}
      <a class="button secondary" href="#/session/${x.session_id}">Change day or time</a>
      ${coverButton()}
      <button type="button" class="danger" data-act="restore">${s.state === 'extra' ? 'Remove this extra class' : 'Undo the move'}</button>`;
  } else {
    actions = `
      <a class="button" href="#/session-new?${moveQ}">📅 Move to another day</a>
      <button type="button" class="secondary" data-act="cancel-class">✕ Cancel this class</button>
      ${coverButton()}`;
  }

  function coverButton() {
    const cv = coverFor(s.classId, date, s.start, { student: !!s.studentId });
    if (cv) return `<a class="button secondary" href="#/cover-edit/${cv.cover_id}">🙋 Taken by ${esc(teacherName(cv))}${cv.end_date ? ` (${esc(coverDays(cv))})` : ''}</a>`;
    // An individual student's class can only go in a several-days handover.
    if (s.studentId) return `<a class="button secondary" href="#/cover/${s.classId}?range=1&date=${date}">🙋 Assign another teacher</a>`;
    return `<a class="button secondary" href="#/cover/${s.classId}?date=${date}&time=${s.start}">🙋 Assign another teacher</a>`;
  }

  render(`
    <a class="back" href="${calendarOf(date)}">‹ ${esc(dateLong(date))}</a>
    <h2 class="page-title">${esc(s.title)}</h2>
    <div class="facts slot-facts${s.off ? ' off' : ''}">
      <p><strong>${esc(dateLong(date))} · ${esc(slotTime(s))}</strong></p>
      ${s.state ? `<p class="state-tag">${esc(stateText(s))}</p>` : ''}
      ${s.sub ? `<p>📍 ${esc(s.sub)}</p>` : ''}
      ${x?.notes ? `<p class="notes">${esc(x.notes)}</p>` : ''}
      ${st?.phone ? `<p><a href="${esc(telHref(st.phone))}">📞 Call ${esc(st.name)}</a></p>` : ''}
    </div>
    <div class="actions">${actions}</div>
    <p class="center"><a href="${st ? `#/student/${st.student_id}` : `#/class/${s.classId}`}">Open ${esc(st ? st.name : cls?.name || 'class')}</a></p>
  `, {
    click(e) {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel-class') {
        const why = prompt(`Cancel ${s.title} on ${dateLong(date)}?\n\nReason (optional, goes in the message):`, '');
        if (why === null) return;
        const saved = store.save('sessions', {
          change: 'cancel', class_id: s.classId, student_id: s.studentId, from_date: date, from_time: s.start,
          date: '', start_time: '', end_time: '', notes: why.trim(),
        });
        if (!saved) return toast('This phone could not save.');
        toast(`${s.title}: ${dateShort(date)} cancelled`, () => store.remove('sessions', saved.session_id));
        location.replace(`#/slot?${new URLSearchParams({ d: date, c: s.classId, t: s.start, x: saved.session_id, ...(s.studentId ? { s: s.studentId } : {}) })}`);
      }
      if (act === 'restore') {
        const msg = s.state === 'extra' ? `Remove the extra class on ${dateLong(date)}?` : s.state === 'cancelled' ? `Bring back ${s.title} on ${dateLong(date)}?` : 'Undo the move? The class goes back to its usual day and time.';
        if (!confirm(msg)) return;
        store.remove('sessions', x.session_id);
        toast('Done', () => store.save('sessions', x));
        location.replace(calendarOf(s.state === 'moved' || s.state === 'cancelled' ? date : x.from_date || date));
      }
    },
  });
}

// ---------- adding or moving a class ----------

/**
 * #/session-new?k=extra[&d=][&c=][&s=]           an extra class
 * #/session-new?k=move&c=&fd=&ft=&fe=[&s=]       move a regular class
 * #/session/<id>                                 change one
 */
export function renderSessionForm({ id, query = new URLSearchParams() }) {
  const existing = id ? store.get('sessions', id) : null;
  if (id && !existing) return render('<p class="empty">That class change is not on this phone.</p>');
  const kind = existing?.change || (query.get('k') === 'move' ? 'move' : 'extra');
  if (kind === 'cancel') return location.replace(`#/slot?${new URLSearchParams({ d: existing.from_date, c: existing.class_id, t: existing.from_time, x: existing.session_id })}`);

  const classes = store.listClasses({ includeInactive: false });
  const classId = existing?.class_id || query.get('c') || '';
  const studentId = existing?.student_id ?? query.get('s') ?? '';
  const fromDate = existing?.from_date || query.get('fd') || '';
  const fromTime = existing?.from_time || query.get('ft') || '';
  const fromEnd = query.get('fe') || '';
  const cls0 = store.get('classes', classId) || null;
  const st0 = studentId ? store.get('students', studentId) : null;

  if (kind === 'move' && (!cls0 || !isDate(fromDate))) return render('<p class="empty">That class is not on this phone.</p>');
  if (!classes.length) return render('<p class="empty">Add a class first (Classes → + New class).</p>');

  // Defaults: the original slot's length for a move; an hour, at 5:30 pm, for an extra.
  const date0 = existing?.date || (isDate(query.get('d')) ? query.get('d') : kind === 'move' ? addDays(fromDate, 1) : todayIso());
  const start0 = existing?.start_time || fromTime || '17:30';
  const end0 = existing?.end_time || (fromEnd || addMinutes(start0, 60));
  let duration = (minutes(end0) ?? 0) - (minutes(start0) ?? 0) || 60;

  const title = kind === 'move' ? `Move ${st0?.name || cls0?.name}` : existing ? 'Extra class' : 'Add a class';
  const original = kind === 'move'
    ? `<p class="facts">Usually <strong>${esc(dateLong(fromDate))} · ${esc(slotTime({ start: fromTime, end: fromEnd || existing?.end_time || '' }) || time12(fromTime))}</strong></p>` : '';

  render(`
    <form class="edit-form" novalidate>
      <div class="form-head"><h2>${esc(title)}</h2></div>
      ${original}
      ${kind === 'extra' ? `
        <label class="field">Class <select name="class_id">${classes.map((c) => `<option value="${c.class_id}"${c.class_id === (cls0?.class_id || classes[0].class_id) ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="field student-field">Student <select name="student_id"></select></label>` : ''}
      <label class="field">${kind === 'move' ? 'New date' : 'Date'} <input type="date" name="date" value="${esc(date0)}" required></label>
      <p class="hint day-name"></p>
      <div class="two-col">
        <label class="field">From <input type="time" name="start_time" value="${esc(start0)}" required></label>
        <label class="field">To <input type="time" name="end_time" value="${esc(end0)}"></label>
      </div>
      <label class="field">Note <span class="hint">optional · e.g. “at the studio”, reason</span><input name="notes" value="${esc(existing?.notes || '')}" autocomplete="off"></label>
      <p class="form-error error" hidden></p>
      <div class="form-bar"><button type="button" class="secondary" data-act="cancel">Cancel</button><button type="submit" class="save">${kind === 'move' ? 'Move class' : 'Save class'}</button></div>
    </form>`, {
    click(e) {
      if (e.target.closest('[data-act=cancel]')) back(calendarOf(date0));
    },
    change(e) {
      const f = e.currentTarget.querySelector('form');
      if (e.target.name === 'class_id') fillStudents(f);
      if (e.target.name === 'date') showDay(f);
      if (e.target.name === 'start_time' && isTime(e.target.value)) f.elements.end_time.value = addMinutes(e.target.value, duration);
      if (e.target.name === 'end_time') duration = (minutes(e.target.value) ?? 0) - (minutes(f.elements.start_time.value) ?? 0) || duration;
    },
    submit(e) {
      e.preventDefault();
      const f = e.target;
      const el = f.elements;
      const date = el.date.value;
      const start = el.start_time.value;
      const end = el.end_time.value;
      if (!isDate(date)) return showError(f, 'Pick the date.');
      if (!isTime(start)) return showError(f, 'Pick the start time.');
      if (end && minutes(end) <= minutes(start)) return showError(f, 'The end time is before the start.');
      const cid = kind === 'extra' ? el.class_id.value : cls0.class_id;
      const c = store.get('classes', cid);
      const sid = kind === 'extra' ? (c?.kind === 'individual' ? el.student_id.value : '') : studentId;
      if (kind === 'extra' && c?.kind === 'individual' && !sid) return showError(f, 'Pick the student, or add them first in Individual students.');
      if (kind === 'move' && date === fromDate && start === fromTime) return showError(f, 'That is its usual day and time. Pick another.');
      const saved = store.save('sessions', {
        ...(existing || {}), change: kind, class_id: cid, student_id: sid || '', date, start_time: start, end_time: end,
        from_date: kind === 'move' ? fromDate : '', from_time: kind === 'move' ? fromTime : '', notes: el.notes.value.trim(),
      });
      if (!saved) return showError(f, 'This phone could not save.');
      const who = sid ? store.get('students', sid)?.name : c?.name;
      toast(kind === 'move' ? `${who}: moved to ${dateShort(date)}` : `${who}: class added on ${dateShort(date)}`);
      // Open the class on its new date, where she can tell the group.
      location.replace(`#/slot?${new URLSearchParams({ d: date, c: cid, t: start, x: saved.session_id, ...(sid ? { s: sid } : {}) })}`);
    },
  });

  const form = document.querySelector('main form');
  if (kind === 'extra') fillStudents(form);
  showDay(form);

  /** Individual students need a student; group classes don't. */
  function fillStudents(f) {
    const c = store.get('classes', f.elements.class_id.value);
    const field = f.querySelector('.student-field');
    const individual = c?.kind === 'individual';
    field.hidden = !individual;
    if (!individual) return;
    const month = (f.elements.date?.value || date0).slice(0, 7);
    const list = store.studentsOf(c.class_id).filter((s) => !s.left_month || s.left_month >= month);
    const want = f.elements.student_id.value || studentId;
    f.elements.student_id.innerHTML = list.length
      ? `<option value="">Choose…</option>${list.map((s) => `<option value="${s.student_id}"${s.student_id === want ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}`
      : '<option value="">No students yet</option>';
    if (!want && list.length === 1) f.elements.student_id.value = list[0].student_id;
    // An individual student's own timing, if they have one, as the default time.
    const own = parseSchedule(store.get('students', f.elements.student_id.value)?.schedule)[0];
    if (own && !existing && !query.get('ft')) {
      f.elements.start_time.value = own.start;
      if (own.end) f.elements.end_time.value = own.end;
    }
  }

  /** "Saturday · already has Malhar 5:30–6:30 pm" so clashes are visible. */
  function showDay(f) {
    const d = f.elements.date.value;
    const out = f.querySelector('.day-name');
    if (!isDate(d)) { out.textContent = ''; return; }
    const there = slotsOn(d).filter((s) => !s.off && s.session?.session_id !== existing?.session_id);
    out.textContent = `${d === todayIso() ? 'Today' : dateLong(d)} · ${there.length ? `already: ${there.map((s) => `${s.title.split(/[\s-]+/)[0]} ${slotTime(s)}`).join(', ')}` : 'no other classes'}`;
  }
}

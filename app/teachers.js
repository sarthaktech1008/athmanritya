// Alternate teachers, and handing a class to one of them ("a cover").
// A cover is one class session (a date and a time) given to an alternate
// teacher. Saving one can open WhatsApp to that teacher with the request typed.

import * as store from './store.js';
import { render, toast, slotsOn } from './views.js';
import {
  esc, todayIso, addDays, weekdayOfIso, dateLong, dateShort, time12, parseSchedule, slotTime, telHref, waToPerson, fillTemplate,
} from './format.js';

const back = () => (history.length > 1 ? history.back() : (location.hash = '#/teachers'));

function showError(form, msg) {
  const el = form.querySelector('.form-error');
  el.textContent = msg;
  el.hidden = !msg;
}

const formBar = (label = 'Save') => `<div class="form-bar"><button type="button" class="secondary" data-act="cancel">Cancel</button><button type="submit" class="save">${label}</button></div>`;

/**
 * Who covers a class on a date, if anyone: a cover for that one class first,
 * then a handover of several days (one class, or all of them). An individual
 * student's class (student: true) is only covered by a handover.
 */
export function coverFor(classId, date, start = '', { student = false } = {}) {
  const covers = store.listCovers({ classId });
  const one = student ? null : covers.find((c) => !c.end_date && c.class_id === classId && c.date === date
    && (!c.start_time || !start || c.start_time === start));
  return one || covers.find((c) => c.end_date && c.date <= date && date <= c.end_date) || null;
}

/** "22–28 Dec" for a handover, '' for one class. */
export function coverDays(c) {
  if (!c.end_date) return '';
  return c.date.slice(0, 7) === c.end_date.slice(0, 7)
    ? `${Number(c.date.slice(8))}–${dateShort(c.end_date)}`
    : `${dateShort(c.date)} – ${dateShort(c.end_date)}`;
}

export function teacherName(cover) {
  return store.get('teachers', cover.teacher_id)?.name || cover.teacher_name || 'another teacher';
}

// ---------- the list ----------

export function renderTeachers() {
  const today = todayIso();
  const rows = store.listTeachers().map((t) => {
    const next = store.listCovers({ teacherId: t.teacher_id, from: today });
    return `<li class="student-item">
      <a class="student-row" href="#/teacher-edit/${t.teacher_id}">
        <span class="name">${esc(t.name)}</span>
        <span class="hint">${t.phone ? esc(t.phone) : 'No phone yet'}${next.length ? ` · next: ${esc(dateShort(next[0].date))}` : ''}</span>
      </a>
      ${t.phone ? `<a class="button call-sm" href="${esc(waToPerson(t.phone, ''))}" target="_blank" rel="noopener" aria-label="WhatsApp ${esc(t.name)}">💬</a>
        <a class="button call-sm" href="${esc(telHref(t.phone))}" aria-label="Call ${esc(t.name)}">📞</a>` : ''}
    </li>`;
  }).join('');
  const upcoming = store.listCovers({ from: today });
  render(`
    <div class="page-head"><h2 class="page-title">Alternate teachers</h2><a class="button secondary" href="#/teacher-new">+ Add</a></div>
    <p class="hint">Teachers who take a class when you can't. Tap a class on the calendar to hand them that class, or hand over several days at once.</p>
    <a class="button wide" href="#/cover/all?range=1">🗓 Away for a few days? Assign a teacher</a>
    <ul class="students">${rows || '<li class="empty small">No alternate teachers yet.</li>'}</ul>
    ${upcoming.length ? `<h3 class="section">Coming up</h3><ul class="students">${upcoming.map(coverRow).join('')}</ul>` : ''}
  `);
}

export function coverRow(c) {
  const cls = c.class_id ? store.get('classes', c.class_id) : null;
  const when = c.end_date ? `${esc(dateLong(c.date))} → ${esc(dateLong(c.end_date))}` : `${esc(dateLong(c.date))}${c.start_time ? ` · ${esc(time12(c.start_time))}` : ''}`;
  return `<li class="student-item cover-item">
    <a class="student-row" href="#/cover-edit/${c.cover_id}">
      <span class="name">${when}</span>
      <span class="hint">${esc(c.class_id ? cls?.name || 'Class' : 'All classes')} · <strong>${esc(teacherName(c))}</strong></span>
    </a>
  </li>`;
}

// ---------- a teacher ----------

export function renderTeacherForm(id) {
  const t = id ? store.get('teachers', id) : { name: '', phone: '', notes: '' };
  if (!t) return render('<p class="empty">That teacher is not on this phone.</p>');
  const covers = id ? store.listCovers({ teacherId: id }).reverse().slice(0, 12) : [];
  render(`
    <form class="edit-form" novalidate>
      <div class="form-head"><h2>${id ? esc(t.name) : 'New alternate teacher'}</h2>
        ${id ? '<button type="button" class="danger small" data-act="delete">Delete</button>' : ''}</div>
      ${id && t.phone ? `<div class="actions two"><a class="button" href="${esc(telHref(t.phone))}">📞 Call</a><a class="button secondary" href="${esc(waToPerson(t.phone, ''))}" target="_blank" rel="noopener">💬 WhatsApp</a></div>` : ''}
      <label class="field">Name <input name="name" value="${esc(t.name)}" required autocomplete="off"></label>
      <label class="field">Mobile number ${'contacts' in navigator ? '<button type="button" class="link from-phone" data-act="pick">Pick from contacts</button>' : ''}
        <input name="phone" type="tel" inputmode="tel" value="${esc(t.phone)}" placeholder="98765 43210" autocomplete="off"></label>
      <label class="field">Notes <span class="hint">optional · e.g. which classes they can take</span><textarea name="notes">${esc(t.notes)}</textarea></label>
      <p class="form-error error" hidden></p>
      ${covers.length ? `<h3 class="section">Classes they took</h3><ul class="students">${covers.map(coverRow).join('')}</ul>` : ''}
      ${formBar()}
    </form>`, {
    async click(e) {
      const form = e.currentTarget.querySelector('form');
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel') back();
      if (act === 'pick') {
        try {
          const [p] = await navigator.contacts.select(['name', 'tel'], { multiple: false });
          if (p?.tel?.[0]) form.elements.phone.value = p.tel[0];
          if (!form.elements.name.value && p?.name?.[0]) form.elements.name.value = p.name[0];
        } catch (err) { console.error('Contact picker failed', err); }
      }
      if (act === 'delete' && confirm(`Remove ${t.name} from alternate teachers? Classes they already took stay in the record.`)) {
        store.remove('teachers', id);
        location.replace('#/teachers');
      }
    },
    submit(e) {
      e.preventDefault();
      const f = e.target.elements;
      if (!f.name.value.trim()) return showError(e.target, 'Add the teacher\'s name.');
      const saved = store.save('teachers', { ...t, name: f.name.value.trim(), phone: f.phone.value.trim(), notes: f.notes.value.trim() });
      if (!saved) return showError(e.target, 'This phone could not save.');
      toast(`${saved.name} saved`);
      back();
    },
  });
}

// ---------- handing a class to a teacher ----------

/** The next date (from today) the class meets, or today. */
function nextClassDate(cls) {
  const days = new Set(parseSchedule(cls?.schedule).map((s) => s.day));
  if (!days.size) return todayIso();
  for (let i = 0; i < 14; i++) {
    const d = addDays(todayIso(), i);
    if (days.has(weekdayOfIso(d))) return d;
  }
  return todayIso();
}

/**
 * #/cover/<classId>[?date=&time=]   one class
 * #/cover/<classId|all>?range=1     several days (away at an event): every class from one date to another
 * #/cover-edit/<coverId>
 */
export function renderCoverForm({ classId, coverId, date, time, range }) {
  const existing = coverId ? store.get('covers', coverId) : null;
  if (coverId && !existing) return render('<p class="empty">That cover is not on this phone.</p>');
  const several = existing ? !!existing.end_date : !!range;
  const allClasses = store.listClasses({ includeInactive: false });
  const classes = several ? allClasses : allClasses.filter((c) => c.kind !== 'individual');
  const teachers = store.listTeachers();
  const wantClass = existing ? existing.class_id : classId === 'all' ? '' : classId;
  const c0 = store.get('classes', wantClass) || (several ? null : classes[0]);
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  const date0 = existing?.date || (isDay(date) ? date : several ? todayIso() : nextClassDate(c0));
  const end0 = existing?.end_date || addDays(date0, several ? 2 : 0);
  const templates = store.listTemplates('teacher');
  const template = templates[0]?.text
    || 'Namaste {teacher} 🙏\nCould you please take my class ({class}) on {date} at {time}?\nPlace: {place}\nPlease let me know. Thank you!';
  let edited = false;
  const backTo = c0 ? `#/class/${c0.class_id}` : '#/teachers';

  if (!teachers.length) {
    return render(`
      <a class="back" href="${backTo}">‹ Back</a>
      <h2 class="page-title">Assign another teacher</h2>
      <p>No alternate teachers yet. Add one first: just a name and a mobile number.</p>
      <a class="button" href="#/teacher-new">+ Add an alternate teacher</a>`);
  }

  const switchTo = (r) => `#/cover/${c0?.class_id || 'all'}?${new URLSearchParams({ ...(isDay(date0) ? { date: date0 } : {}), ...(r ? { range: '1' } : {}) })}`;

  render(`
    <form class="edit-form" novalidate>
      <div class="form-head"><h2>${existing ? 'Handed to another teacher' : 'Assign another teacher'}</h2>
        ${existing ? '<button type="button" class="danger small" data-act="delete">Remove</button>' : ''}</div>
      ${existing ? '' : `<div class="segmented" role="tablist">
        <a role="tab" href="${switchTo(false)}" aria-selected="${!several}"${several ? '' : ' class="on"'}>One class</a>
        <a role="tab" href="${switchTo(true)}" aria-selected="${several}"${several ? ' class="on"' : ''}>Several days</a></div>`}
      ${several ? `
        <p class="hint">Away at an event? Every class from the first day to the last goes to this teacher.</p>
        <label class="field">Classes <select name="class_id"><option value="">All classes</option>${classes.map((c) => `<option value="${c.class_id}"${c.class_id === c0?.class_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <div class="two-col">
          <label class="field">From <input type="date" name="date" value="${esc(date0)}" required></label>
          <label class="field">To <input type="date" name="end_date" value="${esc(end0)}" required></label>
        </div>
        <p class="hint range-count"></p>` : `
        <label class="field">Class <select name="class_id">${classes.map((c) => `<option value="${c.class_id}"${c.class_id === c0?.class_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <div class="two-col">
          <label class="field">Date <input type="date" name="date" value="${esc(date0)}" required></label>
          <label class="field">Time <select name="start_time"></select></label>
        </div>`}
      <label class="field">Teacher <select name="teacher_id">${teachers.map((t) => `<option value="${t.teacher_id}"${t.teacher_id === existing?.teacher_id ? ' selected' : ''}>${esc(t.name)}${t.phone ? '' : ' (no phone)'}</option>`).join('')}</select></label>
      <p class="hint"><a href="#/teacher-new">+ Add another teacher</a></p>
      <label class="field">Notes <span class="hint">optional, for you</span><input name="notes" value="${esc(existing?.notes || '')}" autocomplete="off"></label>
      <label class="field">WhatsApp message <span class="hint">edit freely</span><textarea name="text" rows="${several ? 10 : 6}"></textarea></label>
      <p class="form-error error" hidden></p>
      <button type="button" class="secondary wide" data-act="save-only">Save without sending</button>
      ${formBar('Save & send on WhatsApp')}
    </form>`, {
    click(e) {
      const act = e.target.closest('[data-act]')?.dataset.act;
      const form = e.currentTarget.querySelector('form');
      if (act === 'cancel') back();
      if (act === 'save-only') save(form, false);
      if (act === 'delete' && confirm(several ? 'Remove this handover? Those classes go back to you.' : 'Remove this cover? The class goes back to you.')) {
        store.remove('covers', existing.cover_id);
        toast('Removed', () => store.save('covers', existing));
        back();
      }
    },
    change(e) {
      const form = e.currentTarget.querySelector('form');
      if (!several && e.target.name === 'class_id') {
        form.elements.date.value = nextClassDate(store.get('classes', e.target.value));
        fillTimes(form);
      }
      if (!several && e.target.name === 'date') fillTimes(form);
      if (several && e.target.name === 'date' && form.elements.end_date.value < e.target.value) form.elements.end_date.value = e.target.value;
      if (['class_id', 'date', 'end_date', 'start_time', 'teacher_id'].includes(e.target.name)) refreshText(form);
    },
    input(e) { if (e.target.name === 'text') edited = true; },
    submit(e) { e.preventDefault(); save(e.target, true); },
  });

  const form = document.querySelector('main form');
  if (!several) fillTimes(form, existing?.start_time ?? time);
  refreshText(form);

  /** The time choices: that weekday's slots for the class, else whole day. */
  function fillTimes(f, keep) {
    const cls = store.get('classes', f.elements.class_id.value);
    const slots = parseSchedule(cls?.schedule).filter((s) => s.day === weekdayOfIso(f.elements.date.value || todayIso()));
    const want = keep ?? f.elements.start_time.value;
    const opts = slots.map((s) => `<option value="${s.start}"${s.start === want ? ' selected' : ''}>${esc(slotTime(s))}</option>`);
    if (want && !slots.some((s) => s.start === want)) opts.push(`<option value="${esc(want)}" selected>${esc(time12(want))}</option>`);
    opts.push(`<option value=""${!want && slots.length > 1 ? ' selected' : ''}>${slots.length > 1 ? 'All classes that day' : 'Whole class'}</option>`);
    f.elements.start_time.innerHTML = opts.join('');
  }

  /** Every class in the range (cancelled ones left out), for the message and the count. */
  function classesInRange(f) {
    const from = f.elements.date.value;
    const to = f.elements.end_date.value;
    const cid = f.elements.class_id.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return [];
    const out = [];
    for (let d = from, i = 0; d <= to && i < 92; d = addDays(d, 1), i++) {
      for (const s of slotsOn(d)) if (!s.off && (!cid || s.classId === cid)) out.push(s);
    }
    return out;
  }

  function singleValues(f) {
    const cls = store.get('classes', f.elements.class_id.value);
    const t = store.get('teachers', f.elements.teacher_id.value);
    const day = weekdayOfIso(f.elements.date.value || todayIso());
    const start = f.elements.start_time.value;
    const slots = parseSchedule(cls?.schedule).filter((s) => s.day === day);
    const slot = slots.find((s) => s.start === start);
    let when = slot ? slotTime(slot) : start ? time12(start) : slots.length ? slots.map(slotTime).join(' and ') : 'the usual time';
    if (!start && slots.length > 1) when = `${time12(slots[0].start)}–${time12(slots[slots.length - 1].end || slots[slots.length - 1].start)}`;
    return { teacher: (t?.name || '').split(' ')[0], class: cls?.name || '', date: dateLong(f.elements.date.value), time: when, place: cls?.place || '' };
  }

  function rangeText(f) {
    const t = store.get('teachers', f.elements.teacher_id.value);
    const list = classesInRange(f);
    const from = dateLong(f.elements.date.value);
    const to = dateLong(f.elements.end_date.value);
    const lines = list.map((s) => `• ${dateLong(s.date)}, ${slotTime(s)}: ${s.title}${s.sub ? ` (${s.sub})` : ''}`);
    return `Namaste ${(t?.name || '').split(' ')[0]} 🙏\nI am away from ${from} to ${to}. Could you please take my classes?\n\n${lines.join('\n') || '(no classes in these days)'}\n\nPlease let me know. Thank you!`;
  }

  function refreshText(f) {
    if (several) {
      const n = classesInRange(f).length;
      f.querySelector('.range-count').textContent = n ? `${n} class${n > 1 ? 'es' : ''} in these days.` : 'No classes in these days.';
    }
    if (edited && !confirm('Update the message for your changes? Your edits to it will be replaced.')) return;
    edited = false;
    f.elements.text.value = several ? rangeText(f) : fillTemplate(template, singleValues(f));
  }

  function save(f, send) {
    const el = f.elements;
    if (!el.date.value) return showError(f, several ? 'Pick the first day.' : 'Pick the date.');
    if (several && (!el.end_date.value || el.end_date.value < el.date.value)) return showError(f, 'The last day is before the first.');
    if (several && el.end_date.value > addDays(el.date.value, 91)) return showError(f, 'At most three months at a time.');
    const t = store.get('teachers', el.teacher_id.value);
    const text = el.text.value.trim();
    if (send && !t?.phone) return showError(f, `${t?.name || 'This teacher'} has no phone number yet. Add it, or tap "Save without sending".`);
    const saved = store.save('covers', {
      ...(existing || {}), class_id: el.class_id.value, teacher_id: el.teacher_id.value, date: el.date.value,
      end_date: several ? el.end_date.value : '', start_time: several ? '' : el.start_time.value, notes: el.notes.value.trim(),
    });
    if (!saved) return showError(f, 'This phone could not save.');
    if (send) window.open(waToPerson(t.phone, text), '_blank', 'noopener');
    toast(several ? `${coverDays(saved)}: ${t?.name || 'teacher'} takes ${saved.class_id ? 'the class' : 'your classes'}` : `${dateShort(saved.date)}: ${t?.name || 'teacher'} takes the class`);
    location.replace(saved.class_id ? `#/class/${saved.class_id}` : '#/teachers');
  }
}

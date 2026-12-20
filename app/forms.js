// The edit forms: class, student, payment, template. One screen each, Save at
// the bottom. Saving writes to this phone instantly; the sheet gets it on sync.

import * as store from './store.js';
import { render, toast } from './views.js';
import {
  esc, rupees, todayIso, thisMonth, monthLabel, monthLong, WEEKDAYS, weekdayLong, parseSchedule, formatSchedule, isMonth,
} from './format.js';
import { feeFor, monthsOff } from './fees.js';

const back = () => history.length > 1 ? history.back() : (location.hash = '#/today');

/** Blank money stays blank (blank is not zero). Returns '' / number / null if invalid. */
function money(v) {
  const s = String(v ?? '').replace(/[₹,\s]/g, '');
  if (s === '') return '';
  const n = Number(s);
  return isFinite(n) && n >= 0 ? n : null;
}

function formBar(saveLabel = 'Save') {
  return `<div class="form-bar"><button type="button" class="secondary" data-act="cancel">Cancel</button><button type="submit" class="save">${saveLabel}</button></div>`;
}

function showError(form, msg) {
  const el = form.querySelector('.form-error');
  el.textContent = msg;
  el.hidden = !msg;
  if (msg) el.scrollIntoView({ block: 'center' });
}

// ---------- schedule editor: rows of day + start + end ----------

function slotRow(s = { day: 'Mon', start: '', end: '' }) {
  return `<div class="slot">
    <select name="slot_day" aria-label="Day">${WEEKDAYS.map((d) => `<option value="${d}"${d === s.day ? ' selected' : ''}>${weekdayLong(d)}</option>`).join('')}</select>
    <input type="time" name="slot_start" value="${esc(s.start)}" aria-label="Starts">
    <input type="time" name="slot_end" value="${esc(s.end)}" aria-label="Ends">
    <button type="button" class="link remove-slot" aria-label="Remove this day">✕</button>
  </div>`;
}

function scheduleEditor(text, label = 'Class timings') {
  const slots = parseSchedule(text);
  return `<fieldset class="schedule">
    <legend>${label} <span class="hint">day, from, to</span></legend>
    <div class="slots">${slots.map(slotRow).join('')}</div>
    <button type="button" class="secondary add-slot">+ Add a day</button>
  </fieldset>`;
}

function wireSchedule(e) {
  if (e.target.closest('.add-slot')) {
    const box = e.target.closest('fieldset').querySelector('.slots');
    const last = [...box.querySelectorAll('.slot')].pop();
    const prev = last ? { day: WEEKDAYS[(WEEKDAYS.indexOf(last.querySelector('select').value) + 1) % 7], start: last.querySelector('[name=slot_start]').value, end: last.querySelector('[name=slot_end]').value } : undefined;
    box.insertAdjacentHTML('beforeend', slotRow(prev));
    return true;
  }
  if (e.target.closest('.remove-slot')) {
    e.target.closest('.slot').remove();
    return true;
  }
  return false;
}

/** Reads the editor back to "Mon 17:00-18:30, …", or an error message. */
function readSchedule(form) {
  const slots = [];
  for (const row of form.querySelectorAll('.slot')) {
    const day = row.querySelector('select').value;
    const start = row.querySelector('[name=slot_start]').value;
    const end = row.querySelector('[name=slot_end]').value;
    if (!start && !end) continue;
    if (!start) return { error: `${weekdayLong(day)}: add the start time.` };
    if (end && end <= start) return { error: `${weekdayLong(day)}: the end time must be after the start.` };
    slots.push({ day, start, end });
  }
  return { value: formatSchedule(slots) };
}

// ---------- class ----------

export function renderClassForm(id) {
  const c = id ? store.get('classes', id) : { name: '', kind: 'batch', monthly_fee: '', my_share: '', admission_fee: '', schedule: '', place: '', whatsapp_link: '', months_off: '', active: true, notes: '' };
  if (!c) return render('<p class="empty">That class is not on this phone.</p>');
  const hasStudents = id && store.studentsOf(id).length > 0;
  let off = monthsOff(c);

  const offChips = () => off.map((m) => `<span class="tag">${esc(monthLabel(m))}<button type="button" class="link" data-unoff="${m}" aria-label="Remove ${esc(monthLabel(m))}">✕</button></span>`).join('') || '<span class="hint">None</span>';

  render(`
    <form class="edit-form" novalidate>
      <div class="form-head"><h2>${id ? 'Edit class' : 'New class'}</h2>
        ${id && store.isOwner() ? '<button type="button" class="danger small" data-act="delete">Delete</button>' : ''}</div>
      <label class="field">Class name <input name="name" value="${esc(c.name)}" required autocomplete="off"></label>
      <fieldset class="choice">
        <legend>Type</legend>
        <label><input type="radio" name="kind" value="batch"${c.kind !== 'individual' ? ' checked' : ''}> Group class <span class="hint">one timetable, a WhatsApp group</span></label>
        <label><input type="radio" name="kind" value="individual"${c.kind === 'individual' ? ' checked' : ''}> Individual students <span class="hint">at their homes, own timings</span></label>
      </fieldset>
      <div class="two-col">
        <label class="field">Monthly fee <input name="monthly_fee" inputmode="decimal" value="${esc(c.monthly_fee)}" placeholder="₹"></label>
        <label class="field">Admission fee <input name="admission_fee" inputmode="decimal" value="${esc(c.admission_fee)}" placeholder="₹ (optional)"></label>
      </div>
      <label class="field batch-only">Your share <span class="hint">optional · if the venue keeps part of each fee (e.g. 700 of 1200)</span>
        <input name="my_share" inputmode="decimal" value="${esc(c.my_share ?? '')}" placeholder="Whole fee is yours"></label>
      <p class="hint individual-only">For individual students, set each student's own fee on the student.</p>
      <div class="batch-only">
        ${scheduleEditor(c.schedule)}
        <label class="field">Place <input name="place" value="${esc(c.place)}" placeholder="e.g. Community hall, CDA"></label>
        <label class="field">WhatsApp group invite link <span class="hint">optional · in WhatsApp: group name → Invite via link → Copy</span>
          <input name="whatsapp_link" type="url" value="${esc(c.whatsapp_link)}" placeholder="https://chat.whatsapp.com/…"></label>
      </div>
      <fieldset class="months-off">
        <legend>Months with no class <span class="hint">no fee is due</span></legend>
        <div class="tags">${offChips()}</div>
        <div class="row"><input type="month" name="off_add" value="${thisMonth()}"><button type="button" class="secondary" data-act="add-off">Add</button></div>
      </fieldset>
      ${id ? `<label class="check"><input type="checkbox" name="active"${c.active !== false ? ' checked' : ''}> Class is running <span class="hint">untick to hide it from Today and Fees</span></label>` : ''}
      <label class="field">Notes <textarea name="notes">${esc(c.notes)}</textarea></label>
      <p class="form-error error" hidden></p>
      ${formBar()}
    </form>`, {
    click(e) {
      const form = e.currentTarget.querySelector('form');
      if (wireSchedule(e)) return;
      const un = e.target.closest('[data-unoff]');
      if (un) { off = off.filter((m) => m !== un.dataset.unoff); form.querySelector('.tags').innerHTML = offChips(); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel') back();
      if (act === 'add-off') {
        const m = form.elements.off_add.value;
        if (isMonth(m) && !off.includes(m)) { off = [...off, m].sort(); form.querySelector('.tags').innerHTML = offChips(); }
      }
      if (act === 'delete') {
        if (hasStudents) { alert('This class still has students. Delete or move them first, or untick "Class is running" to hide it.'); return; }
        if (!confirm(`Delete the class "${c.name}"?`)) return;
        store.remove('classes', id);
        location.hash = '#/classes';
      }
    },
    change(e) { if (e.target.name === 'kind') toggleKind(e.currentTarget.querySelector('form')); },
    submit(e) {
      e.preventDefault();
      const f = e.target.elements;
      const name = f.name.value.trim();
      if (!name) return showError(e.target, 'Give the class a name.');
      const monthly = money(f.monthly_fee.value);
      const admission = money(f.admission_fee.value);
      const myShare = f.kind.value === 'batch' ? money(f.my_share.value) : '';
      if (monthly === null || admission === null || myShare === null) return showError(e.target, 'Fees must be numbers, like 1500.');
      if (myShare !== '' && monthly !== '' && myShare > monthly) return showError(e.target, 'Your share cannot be more than the monthly fee.');
      const kind = f.kind.value;
      const sched = kind === 'batch' ? readSchedule(e.target) : { value: '' };
      if (sched.error) return showError(e.target, sched.error);
      const link = kind === 'batch' ? f.whatsapp_link.value.trim() : c.whatsapp_link;
      if (link && !/^https:\/\//i.test(link)) return showError(e.target, 'The group link should start with https://');
      const sort = id ? c.sort : Math.max(0, ...store.list('classes').map((x) => Number(x.sort) || 0)) + 1;
      const saved = store.save('classes', {
        ...c, name, kind, monthly_fee: monthly, my_share: myShare, admission_fee: admission, schedule: sched.value,
        place: kind === 'batch' ? f.place.value.trim() : c.place, whatsapp_link: link, months_off: off.join(', '),
        active: id ? f.active.checked : true, sort, notes: f.notes.value.trim(),
      });
      if (!saved) return showError(e.target, 'This phone could not save. Is storage full or private browsing on?');
      toast(`${name} saved`);
      location.replace(`#/class/${saved.class_id}`);
    },
  });
  toggleKind(document.querySelector('main form'));
}

function toggleKind(form) {
  const individual = form.elements.kind.value === 'individual';
  form.querySelectorAll('.batch-only').forEach((el) => { el.hidden = individual; });
  form.querySelectorAll('.individual-only').forEach((el) => { el.hidden = !individual; });
}

// ---------- student ----------

const canPickContacts = () => 'contacts' in navigator && 'select' in navigator.contacts;

export function renderStudentForm({ id, classId }) {
  const s = id ? store.get('students', id) : { name: '', class_id: classId, phone: '', guardian: '', start_month: thisMonth(), left_month: '', monthly_fee: '', schedule: '', address: '', notes: '' };
  if (!s) return render('<p class="empty">That student is not on this phone.</p>');
  const classes = store.listClasses();
  const clsOf = (cid) => store.get('classes', cid);
  const c0 = clsOf(s.class_id) || classes[0];

  render(`
    <form class="edit-form" novalidate>
      <div class="form-head"><h2>${id ? 'Edit student' : 'New student'}</h2></div>
      <label class="field">Name <input name="name" value="${esc(s.name)}" required autocomplete="off"></label>
      <label class="field">Class <select name="class_id">${classes.map((c) => `<option value="${c.class_id}"${c.class_id === c0?.class_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="field">Mobile number ${canPickContacts() ? '<button type="button" class="link from-phone" data-act="pick">Pick from contacts</button>' : ''}
        <input name="phone" type="tel" inputmode="tel" value="${esc(s.phone)}" placeholder="98765 43210" autocomplete="off"></label>
      <label class="field">Parent's name <span class="hint">optional</span><input name="guardian" value="${esc(s.guardian)}" autocomplete="off"></label>
      <div class="two-col">
        <label class="field">Started in <input type="month" name="start_month" value="${esc(s.start_month)}" required></label>
        <label class="field">Own fee <span class="hint">optional</span><input name="monthly_fee" inputmode="decimal" value="${esc(s.monthly_fee)}" placeholder=""></label>
      </div>
      <p class="hint fee-hint"></p>
      <div class="individual-only">
        ${scheduleEditor(s.schedule, 'Class timings at home')}
        <label class="field">Address <input name="address" value="${esc(s.address)}" autocomplete="off"></label>
      </div>
      ${id ? '' : `<fieldset class="admission">
        <label class="check"><input type="checkbox" name="adm"> Admission fee paid</label>
        <label class="field adm-amount" hidden>Amount <input name="adm_amount" inputmode="decimal"></label>
      </fieldset>`}
      <label class="field">Notes <textarea name="notes">${esc(s.notes)}</textarea></label>
      <p class="form-error error" hidden></p>
      ${formBar()}
    </form>`, {
    async click(e) {
      if (wireSchedule(e)) return;
      const form = e.currentTarget.querySelector('form');
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel') back();
      if (act === 'pick') {
        try {
          const [picked] = await navigator.contacts.select(['name', 'tel'], { multiple: false });
          if (!picked) return;
          if (picked.tel?.[0]) form.elements.phone.value = picked.tel[0];
          if (!form.elements.name.value && picked.name?.[0]) form.elements.name.value = picked.name[0];
        } catch (err) {
          console.error('Contact picker failed', err);
        }
      }
    },
    change(e) {
      const form = e.currentTarget.querySelector('form');
      if (e.target.name === 'class_id') refresh(form);
      if (e.target.name === 'adm') form.querySelector('.adm-amount').hidden = !e.target.checked;
    },
    submit(e) {
      e.preventDefault();
      const f = e.target.elements;
      const name = f.name.value.trim();
      if (!name) return showError(e.target, 'Add the student\'s name.');
      if (!isMonth(f.start_month.value)) return showError(e.target, 'Pick the month they started.');
      const fee = money(f.monthly_fee.value);
      if (fee === null) return showError(e.target, 'The fee must be a number, like 1500.');
      const cls = clsOf(f.class_id.value);
      const individual = cls?.kind === 'individual';
      const sched = individual ? readSchedule(e.target) : { value: s.schedule };
      if (sched.error) return showError(e.target, sched.error);
      const phone = f.phone.value.trim();
      const dupe = store.studentsOf(f.class_id.value).find((x) => x.student_id !== id && x.name.trim().toLowerCase() === name.toLowerCase());
      if (dupe && !confirm(`${dupe.name} is already in ${cls.name}. Add another student with the same name?`)) return;
      const record = {
        ...s, name, class_id: f.class_id.value, phone, guardian: f.guardian.value.trim(), start_month: f.start_month.value,
        monthly_fee: fee, schedule: sched.value, address: individual ? f.address.value.trim() : s.address, notes: f.notes.value.trim(),
      };
      if (!record.student_id) record.student_id = store.newId();
      const items = [['students', record]];
      if (!id && f.adm.checked) {
        const amt = money(f.adm_amount.value);
        if (amt === null) return showError(e.target, 'The admission amount must be a number.');
        items.push(['payments', { student_id: record.student_id, month: record.start_month, kind: 'admission', amount: amt, paid_on: todayIso(), mode: '', notes: '' }]);
      }
      if (!store.saveMany(items)) return showError(e.target, 'This phone could not save. Is storage full or private browsing on?');
      toast(`${name} saved`);
      location.replace(`#/student/${record.student_id}`);
    },
  });

  function refresh(form) {
    const cls = clsOf(form.elements.class_id.value);
    const individual = cls?.kind === 'individual';
    form.querySelectorAll('.individual-only').forEach((el) => { el.hidden = !individual; });
    form.elements.monthly_fee.placeholder = cls?.monthly_fee !== '' && cls?.monthly_fee !== undefined ? `${rupees(cls.monthly_fee)} (class fee)` : '₹';
    form.querySelector('.fee-hint').textContent = individual ? 'Individual students: put their fee in "Own fee".' : 'Leave "Own fee" empty to use the class fee.';
    if (form.elements.adm_amount && !form.elements.adm_amount.value) form.elements.adm_amount.value = cls?.admission_fee ?? '';
  }
  refresh(document.querySelector('main form'));
}

// ---------- payment ----------

export function renderPaymentForm(studentId, month, kind = 'fee') {
  const s = store.get('students', studentId);
  if (!s) return render('<p class="empty">That student is not on this phone.</p>');
  const c = store.get('classes', s.class_id);
  const existing = store.paymentsOf(studentId).find((p) => p.month === month && p.kind === kind);
  const p = existing || {
    student_id: studentId, month, kind, amount: kind === 'admission' ? (c?.admission_fee ?? '') : feeFor(s, c), paid_on: todayIso(), mode: '', notes: '',
  };
  const mode = (m, label) => `<label><input type="radio" name="mode" value="${m}"${p.mode === m ? ' checked' : ''}> ${label}</label>`;

  render(`
    <form class="edit-form" novalidate>
      <div class="form-head"><h2>${existing ? 'Payment' : 'Record a payment'}</h2></div>
      <p class="lead"><strong>${esc(s.name)}</strong> · ${esc(c?.name || '')}</p>
      <div class="two-col">
        <label class="field">For the month <input type="month" name="month" value="${esc(p.month)}" required></label>
        <label class="field">What for <select name="kind"><option value="fee"${p.kind === 'fee' ? ' selected' : ''}>Monthly fee</option><option value="admission"${p.kind === 'admission' ? ' selected' : ''}>Admission</option></select></label>
        <label class="field">Amount <input name="amount" inputmode="decimal" value="${esc(p.amount)}" placeholder="₹"></label>
        <label class="field">Paid on <input type="date" name="paid_on" value="${esc(p.paid_on)}"></label>
      </div>
      <fieldset class="choice inline"><legend>How</legend>${mode('cash', 'Cash')}${mode('upi', 'UPI')}${mode('other', 'Other')}</fieldset>
      <label class="field">Notes <input name="notes" value="${esc(p.notes)}" autocomplete="off"></label>
      <p class="form-error error" hidden></p>
      ${existing ? '<button type="button" class="danger wide" data-act="remove">Not paid: remove this payment</button>' : ''}
      ${formBar(existing ? 'Save' : 'Mark paid')}
    </form>`, {
    click(e) {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel') back();
      if (act === 'remove') {
        store.remove('payments', existing.payment_id);
        toast(`${monthLabel(month)} marked not paid for ${s.name}`, () => store.save('payments', existing));
        back();
      }
    },
    submit(e) {
      e.preventDefault();
      const f = e.target.elements;
      if (!isMonth(f.month.value)) return showError(e.target, 'Pick the month this payment is for.');
      const amount = money(f.amount.value);
      if (amount === null) return showError(e.target, 'The amount must be a number, like 1500.');
      const clash = store.paymentsOf(studentId).find((x) => x.month === f.month.value && x.kind === f.kind.value && x.payment_id !== existing?.payment_id);
      if (clash) return showError(e.target, `${monthLong(f.month.value)} is already marked paid for ${s.name}.`);
      const saved = store.save('payments', {
        ...p, month: f.month.value, kind: f.kind.value, amount, paid_on: f.paid_on.value, mode: f.mode.value || '', notes: f.notes.value.trim(),
      });
      if (!saved) return showError(e.target, 'This phone could not save.');
      toast(`${s.name}: ${monthLabel(saved.month)} saved`);
      back();
    },
  });
}

// ---------- templates ----------

export function renderTemplates() {
  const row = (t) => `<li><a class="card" href="#/template/${t.template_id}"><span class="name">${esc(t.name)}</span><span class="hint preview">${esc(t.text)}</span></a></li>`;
  render(`
    <div class="page-head"><h2 class="page-title">Message templates</h2><a class="button secondary" href="#/template-new">+ New</a></div>
    <h3 class="section">For class groups</h3>
    <ul class="cards">${store.listTemplates('group').map(row).join('') || '<li class="empty small">None yet.</li>'}</ul>
    <h3 class="section">For one student</h3>
    <ul class="cards">${store.listTemplates('student').map(row).join('') || '<li class="empty small">None yet.</li>'}</ul>
    <h3 class="section">Asking another teacher</h3>
    <ul class="cards">${store.listTemplates('teacher').map(row).join('') || '<li class="empty small">None yet.</li>'}</ul>
    <p class="hint">Words in {curly brackets} are filled in for you: {class}, {month}, {fee}; for a student {name}, {months} (months due) and {due} (amount due); for a teacher {teacher}, {date}, {time} and {place}.</p>
  `);
}

export function renderTemplateForm(id) {
  const t = id ? store.get('templates', id) : { name: '', use: 'group', text: '', sort: '' };
  if (!t) return render('<p class="empty">That template is not on this phone.</p>');
  render(`
    <form class="edit-form" novalidate>
      <div class="form-head"><h2>${id ? 'Edit template' : 'New template'}</h2>
        ${id ? '<button type="button" class="danger small" data-act="delete">Delete</button>' : ''}</div>
      <label class="field">Name <input name="name" value="${esc(t.name)}" required autocomplete="off" placeholder="e.g. Fee reminder"></label>
      <fieldset class="choice inline"><legend>Sent to</legend>
        <label><input type="radio" name="use" value="group"${t.use !== 'student' ? ' checked' : ''}> A class group</label>
        <label><input type="radio" name="use" value="student"${t.use === 'student' ? ' checked' : ''}> One student</label>
        <label><input type="radio" name="use" value="teacher"${t.use === 'teacher' ? ' checked' : ''}> Another teacher</label></fieldset>
      <label class="field">Message <textarea name="text" rows="7" required>${esc(t.text)}</textarea></label>
      <p class="hint">Fill-ins: {class} {month} {fee} {unpaid} (who hasn’t paid, month by month) · for one student {name} {months} {due} · for a teacher {teacher} {date} {time} {place}</p>
      <p class="form-error error" hidden></p>
      ${formBar()}
    </form>`, {
    click(e) {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel') back();
      if (act === 'delete' && confirm(`Delete the template "${t.name}"?`)) {
        store.remove('templates', id);
        location.replace('#/templates');
      }
    },
    submit(e) {
      e.preventDefault();
      const f = e.target.elements;
      if (!f.name.value.trim() || !f.text.value.trim()) return showError(e.target, 'A template needs a name and a message.');
      const sort = id ? t.sort : Math.max(0, ...store.list('templates').map((x) => Number(x.sort) || 0)) + 1;
      store.save('templates', { ...t, name: f.name.value.trim(), use: f.use.value, text: f.text.value.trim(), sort });
      location.replace('#/templates');
    },
  });
}

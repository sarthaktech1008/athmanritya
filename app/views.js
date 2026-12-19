// The read views: Today, Fees, Classes, a class, a student.
// Each render sets main's handlers by assignment (main.onclick = ...), so
// re-rendering never stacks listeners.

import * as store from './store.js';
import {
  esc, rupees, todayIso, thisMonth, monthAdd, monthRange, monthLabel, monthLong, monthList, dateShort,
  weekdayOf, weekdayLong, WEEKDAYS, parseSchedule, slotTime, scheduleSummary, telHref, addDays, time12, dateLong,
} from './format.js';
import { feeFor, statusFor, isPaid, indexPayments, dueMonths, dueAmount, monthsOff, isEnrolled, paidAmount, shareOf, hasShare } from './fees.js';
import { coverFor, teacherName, coverRow } from './teachers.js';

const main = () => document.getElementById('main');

function setHandlers(handlers = {}) {
  const m = main();
  m.onclick = handlers.click || null;
  m.onsubmit = handlers.submit || null;
  m.oninput = handlers.input || null;
  m.onchange = handlers.change || null;
}

function render(html, handlers) {
  main().innerHTML = html;
  setHandlers(handlers);
}

function loadingOr(html) {
  if (store.hasData()) return html;
  return `<p class="empty">Loading your classes… <br><span class="hint">This needs a connection the very first time.</span></p>`;
}

// ---------- shared bits ----------

export function toast(message, undo) {
  const el = document.getElementById('toast');
  el.innerHTML = `<span>${esc(message)}</span>${undo ? '<button type="button" class="link">Undo</button>' : ''}`;
  el.hidden = false;
  clearTimeout(toast.timer);
  el.onclick = (e) => {
    if (e.target.closest('button') && undo) undo();
    el.hidden = true;
  };
  toast.timer = setTimeout(() => { el.hidden = true; }, 6000);
}

const STATUS_TEXT = { paid: 'Paid', admission: 'Admission', off: 'No class', due: 'Due', upcoming: 'Not due yet', before: 'Not joined', after: 'Left' };

function chip(st, payment) {
  let text = STATUS_TEXT[st];
  if (payment && isPaid(st)) {
    const bits = [rupees(payment.amount), dateShort(payment.paid_on)].filter(Boolean);
    text = `✓ ${text}${bits.length ? ` · ${bits.join(' · ')}` : ''}`;
  }
  return `<span class="chip ${st}">${esc(text)}</span>`;
}

function callButton(phone, label = 'Call') {
  return phone ? `<a class="button call-sm" href="${esc(telHref(phone))}" aria-label="${esc(label)}">📞</a>` : '';
}

/** Marks one month paid at the student's fee, today. Returns the payment. */
export function markPaid(student, cls, month, kind = 'fee') {
  const amount = kind === 'admission' ? (cls?.admission_fee ?? '') : feeFor(student, cls);
  const p = store.save('payments', {
    student_id: student.student_id, month, kind, amount: amount === undefined ? '' : amount,
    paid_on: todayIso(), mode: '', notes: '',
  });
  if (p) toast(`${student.name}: ${monthLabel(month)} marked paid`, () => store.remove('payments', p.payment_id));
  return p;
}

function classOf(student) {
  return store.get('classes', student.class_id);
}

// ---------- Today ----------

/**
 * Every class on a date, from the weekly timetables: group classes (with any
 * cover), and individual students taught at home. A class's "no class" months
 * are skipped, and a student only appears in months they are enrolled.
 */
export function slotsOn(date) {
  const day = weekdayOf(new Date(`${date}T12:00:00`));
  const month = date.slice(0, 7);
  const out = [];
  for (const c of store.listClasses({ includeInactive: false })) {
    if (monthsOff(c).includes(month)) continue;
    if (c.kind !== 'individual') {
      for (const s of parseSchedule(c.schedule)) {
        if (s.day !== day) continue;
        const cover = coverFor(c.class_id, date, s.start);
        out.push({ ...s, title: c.name, sub: c.place, classId: c.class_id, cover: cover ? teacherName(cover) : '', href: `#/class/${c.class_id}` });
      }
    }
    for (const st of store.studentsOf(c.class_id)) {
      if (!isEnrolled(st, month)) continue;
      for (const s of parseSchedule(st.schedule)) {
        if (s.day === day) out.push({ ...s, title: st.name, sub: st.address || c.name, classId: c.class_id, href: `#/student/${st.student_id}` });
      }
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** The day's classes as a list. coverLinks adds "Ask another teacher" to group classes not yet covered. */
export function slotList(slots, { coverLinks = false, date = '' } = {}) {
  return `<ul class="agenda">${slots.map((s) => `
    <li><a href="${s.href}">
      <span class="time">${esc(slotTime(s))}</span>
      <span class="what"><strong>${esc(s.title)}</strong>${s.sub ? `<span class="hint">${esc(s.sub)}</span>` : ''}${s.cover ? `<span class="cover-tag">Taken by ${esc(s.cover)}</span>` : ''}</span>
    </a>${coverLinks && !s.cover && s.href.startsWith('#/class/') ? `<a class="ask-cover" href="#/cover/${s.classId}?date=${date}&time=${s.start}">Ask another teacher</a>` : ''}</li>`).join('')}</ul>`;
}

/** { paid, due, total, collected, dueAmount } for a class in a month. */
function classMonthStats(c, month, idx) {
  const out = { paid: 0, due: 0, total: 0, collected: 0, share: 0, owed: 0, owedKnown: true };
  for (const s of store.studentsOf(c.class_id)) {
    const { status, payment } = statusFor(s, c, month, idx);
    if (status === 'before' || status === 'after') continue;
    out.total += 1;
    if (isPaid(status)) {
      out.paid += 1;
      out.collected += Number(paidAmount(payment, s, c) || 0);
      out.share += Number(shareOf(payment, s, c) || 0);
    } else if (status === 'due' || status === 'upcoming') {
      out.due += 1;
      const fee = feeFor(s, c);
      if (fee === '') out.owedKnown = false;
      else out.owed += Number(fee);
    }
  }
  return out;
}

export function renderToday() {
  const todayDate = todayIso();
  const d = new Date();
  // This week, Monday to Sunday, as dates.
  const monday = addDays(todayDate, -((d.getDay() + 6) % 7));
  const weekDates = WEEKDAYS.map((_, i) => addDays(monday, i));
  const slots = slotsOn(todayDate);
  const anySchedule = weekDates.some((w) => slotsOn(w).length);
  const month = thisMonth();
  const idx = indexPayments(store.list('payments'));
  const classes = store.listClasses({ includeInactive: false });

  const feeCards = classes.map((c) => {
    const s = classMonthStats(c, month, idx);
    if (!s.total) return '';
    return `<li><a class="card fee-card" href="#/fees/${month}#c-${c.class_id}">
      <span class="name">${esc(c.name)}</span>
      <span class="progress"><span style="width:${Math.round((s.paid / s.total) * 100)}%"></span></span>
      <span class="hint">${s.paid} of ${s.total} paid${s.due ? ` · <strong class="due-text">${s.due} due</strong>` : ''}</span>
    </a></li>`;
  }).join('');

  const week = weekDates.map((w) => {
    const list = slotsOn(w);
    if (!list.length) return '';
    return `<h4 class="${w === todayDate ? 'is-today' : ''}">${esc(dateLong(w))}${w === todayDate ? ' · today' : ''}</h4>${slotList(list)}`;
  }).join('');

  render(loadingOr(`
    <h2 class="page-title">${esc(d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}</h2>
    <section>
      <h3 class="section">Today's classes</h3>
      ${slots.length ? slotList(slots, { coverLinks: true, date: todayDate }) : `<p class="empty small">${anySchedule ? 'No classes today.' : 'No class timings yet. Add them in each class (Classes → a class → Edit).'}</p>`}
    </section>
    <section>
      <h3 class="section">Fees · ${esc(monthLong(month))}</h3>
      ${feeCards ? `<ul class="cards">${feeCards}</ul>` : '<p class="empty small">No students yet.</p>'}
    </section>
    ${week ? `<section><details class="week"><summary>This week's timetable</summary>${week}</details></section>` : ''}
  `));
}

// ---------- Fees (the main screen) ----------

export function renderFees(month = thisMonth(), filter = 'all') {
  const idx = indexPayments(store.list('payments'));
  const classes = store.listClasses({ includeInactive: false });
  let collected = 0;
  let share = 0;
  let dueCount = 0;
  let paidCount = 0;

  const sections = classes.map((c) => {
    const rows = store.studentsOf(c.class_id).map((s) => {
      const { status, payment } = statusFor(s, c, month, idx);
      if (status === 'before' || status === 'after') return '';
      if (isPaid(status)) {
        paidCount += 1;
        collected += Number(paidAmount(payment, s, c) || 0);
        share += Number(shareOf(payment, s, c) || 0);
      }
      if (status === 'due') dueCount += 1;
      if (filter === 'due' && !(status === 'due' || status === 'upcoming')) return '';
      if (filter === 'paid' && !isPaid(status)) return '';
      const owed = dueMonths(s, c, idx);
      const fee = feeFor(s, c);
      const sub = [fee !== '' ? `${rupees(fee)}/month` : '', owed.length > 1 ? `${owed.length} months due` : ''].filter(Boolean).join(' · ');
      let action;
      if (isPaid(status)) action = `<a class="chip-btn" href="#/pay/${s.student_id}/${month}/${payment.kind}">${chip(status, payment)}</a>`;
      else if (status === 'off') action = chip('off');
      else action = `<button type="button" class="mark ${status}" data-mark="${s.student_id}">Mark paid</button>`;
      return `<li class="fee-row ${status}">
        <a class="who" href="#/student/${s.student_id}"><span class="name">${esc(s.name)}</span>${sub ? `<span class="hint">${esc(sub)}</span>` : ''}</a>
        ${action}
      </li>`;
    }).join('');
    if (!rows) return '';
    const st = classMonthStats(c, month, idx);
    const off = monthsOff(c).includes(month);
    return `<section class="fee-class" id="c-${c.class_id}">
      <h3><a href="#/class/${c.class_id}">${esc(c.name)}</a><span class="hint">${off ? 'No class this month' : `${st.paid}/${st.total} paid${hasShare(c) && st.share ? ` · yours ${esc(rupees(st.share))}` : ''}`}</span></h3>
      <ul class="fee-list">${rows}</ul>
    </section>`;
  }).join('');

  const tab = (k, label) => `<button type="button" role="tab" data-filter="${k}" aria-selected="${filter === k}">${label}</button>`;
  render(loadingOr(`
    <div class="month-bar">
      <button type="button" class="secondary nav-month" data-month="${monthAdd(month, -1)}" aria-label="Previous month">‹</button>
      <h2>${esc(monthLong(month))}</h2>
      <button type="button" class="secondary nav-month" data-month="${monthAdd(month, 1)}" aria-label="Next month">›</button>
    </div>
    ${month !== thisMonth() ? `<p class="center"><button type="button" class="link" data-month="${thisMonth()}">Back to ${esc(monthLabel(thisMonth()))}</button></p>` : ''}
    <div class="totals">
      <span><strong>${paidCount}</strong> paid</span>
      <span><strong class="${dueCount ? 'due-text' : ''}">${dueCount}</strong> due</span>
      <span>Collected<br><strong>${esc(rupees(collected) || '₹0')}</strong></span>
      ${classes.some(hasShare) ? `<span>Your share<br><strong class="ok-text">${esc(rupees(share) || '₹0')}</strong></span>` : ''}
    </div>
    <div class="tabs three" role="tablist">${tab('all', 'All')}${tab('due', 'Due')}${tab('paid', 'Paid')}</div>
    ${sections || `<p class="empty">${filter === 'all' ? 'No students in this month.' : filter === 'due' ? 'Nobody owes for this month. 🎉' : 'Nobody has paid for this month yet.'}</p>`}
  `), {
    click(e) {
      const m = e.target.closest('[data-month]');
      if (m) { location.hash = `#/fees/${m.dataset.month}${filter !== 'all' ? `/${filter}` : ''}`; return; }
      const f = e.target.closest('[data-filter]');
      if (f) { location.hash = `#/fees/${month}${f.dataset.filter !== 'all' ? `/${f.dataset.filter}` : ''}`; return; }
      const b = e.target.closest('[data-mark]');
      if (b) {
        const s = store.get('students', b.dataset.mark);
        if (s) { markPaid(s, classOf(s), month); renderFees(month, filter); }
      }
    },
  });
  if (location.hash.includes('#c-')) document.getElementById(location.hash.split('#').pop())?.scrollIntoView();
}

// ---------- Classes ----------

export function renderClasses() {
  const month = thisMonth();
  const idx = indexPayments(store.list('payments'));
  const cards = store.listClasses().map((c) => {
    const students = store.studentsOf(c.class_id).filter((s) => isEnrolled(s, month));
    const st = classMonthStats(c, month, idx);
    const fee = c.monthly_fee !== '' ? `${rupees(c.monthly_fee)}/month` : 'Fee not set';
    return `<li><a class="card class-card${c.active === false ? ' inactive' : ''}" href="#/class/${c.class_id}">
      <span class="name">${esc(c.name)}${c.active === false ? ' <span class="hint">(not running)</span>' : ''}</span>
      <span class="hint">${c.kind === 'individual' ? 'At students’ homes' : esc(scheduleSummary(c.schedule) || 'No timings yet')}</span>
      <span class="meta"><span>${students.length} student${students.length === 1 ? '' : 's'} · ${esc(fee)}</span>
        ${st.total ? `<span class="${st.due ? 'due-text' : 'ok-text'}">${st.due ? `${st.due} due` : 'All paid'}</span>` : ''}</span>
    </a></li>`;
  }).join('');
  render(loadingOr(`
    <div class="page-head"><h2 class="page-title">Classes</h2><a class="button secondary" href="#/class-new">+ New class</a></div>
    <ul class="cards">${cards || '<li class="empty">No classes yet.</li>'}</ul>
  `));
}

export function renderClass(id) {
  const c = store.get('classes', id);
  if (!c) return render(`<p class="empty">That class is not on this phone.</p><a class="back" href="#/classes">‹ Classes</a>`);
  const month = thisMonth();
  const idx = indexPayments(store.list('payments'));
  const all = store.studentsOf(id);
  const current = all.filter((s) => !s.left_month || s.left_month >= month);
  const past = all.filter((s) => s.left_month && s.left_month < month);
  const individual = c.kind === 'individual';

  const row = (s) => {
    const { status, payment } = statusFor(s, c, month, idx);
    const owed = dueMonths(s, c, idx);
    const sub = individual ? scheduleSummary(s.schedule) || s.address : (s.phone ? '' : 'No phone yet');
    return `<li class="student-item">
      <a class="student-row" href="#/student/${s.student_id}">
        <span class="name">${esc(s.name)}</span>
        <span class="hint">${owed.length ? `<strong class="due-text">${owed.length} month${owed.length > 1 ? 's' : ''} due</strong>` : (status === 'before' ? `Starts ${esc(monthLabel(s.start_month))}` : 'Up to date')}${sub ? ` · ${esc(sub)}` : ''}</span>
      </a>
      ${status === 'due' ? `<button type="button" class="mark due small" data-mark="${s.student_id}">Paid</button>` : chip(status, payment)}
      ${callButton(s.phone, `Call ${s.name}`)}
    </li>`;
  };

  const off = monthsOff(c).filter((m) => m >= monthAdd(month, -12));
  render(`
    <a class="back" href="#/classes">‹ Classes</a>
    <h2 class="page-title">${esc(c.name)}</h2>
    <div class="facts">
      ${individual ? '<p>Taught at each student’s home. Timings are on each student.</p>' : `<p>${esc(scheduleSummary(c.schedule) || 'No timings yet')}</p>`}
      ${c.place ? `<p>📍 ${esc(c.place)}</p>` : ''}
      <p>Fee: <strong>${c.monthly_fee !== '' ? `${esc(rupees(c.monthly_fee))}/month` : 'not set'}</strong>${hasShare(c) ? ` · <span class="ok-text">your share ${esc(rupees(c.my_share))}</span>` : ''}${c.admission_fee !== '' ? ` · Admission ${esc(rupees(c.admission_fee))}` : ''}</p>
      ${off.length ? `<p>No class in ${esc(monthList(off))}</p>` : ''}
      ${c.notes ? `<p class="notes">${esc(c.notes)}</p>` : ''}
    </div>
    <div class="actions two">
      ${individual ? '' : `<a class="button" href="#/message/${id}">💬 Message group</a>`}
      ${individual ? '' : `<a class="button secondary" href="#/cover/${id}">🙋 Ask another teacher</a>`}
      <a class="button secondary" href="#/class-edit/${id}">Edit class</a>
    </div>
    ${(() => { const cv = store.listCovers({ classId: id, from: todayIso() }); return cv.length ? `<h3 class="section">Taken by another teacher</h3><ul class="students">${cv.map(coverRow).join('')}</ul>` : ''; })()}
    <div class="page-head"><h3 class="section">Students (${current.length})</h3><a class="button secondary small" href="#/student-new/${id}">+ Add student</a></div>
    <ul class="students">${current.map(row).join('') || '<li class="empty small">No students yet.</li>'}</ul>
    ${past.length ? `<details class="past"><summary>Past students (${past.length})</summary><ul class="students">${past.map((s) => `
      <li class="student-item"><a class="student-row" href="#/student/${s.student_id}"><span class="name">${esc(s.name)}</span>
      <span class="hint">${esc(monthLabel(s.start_month))} – ${esc(monthLabel(s.left_month))}${dueMonths(s, c, idx).length ? ` · <strong class="due-text">${dueMonths(s, c, idx).length} due</strong>` : ''}</span></a></li>`).join('')}</ul></details>` : ''}
  `, {
    click(e) {
      const b = e.target.closest('[data-mark]');
      if (b) {
        const s = store.get('students', b.dataset.mark);
        if (s) { markPaid(s, c, month); renderClass(id); }
      }
    },
  });
}

// ---------- a student ----------

export function renderStudent(id) {
  const s = store.get('students', id);
  if (!s) return render(`<p class="empty">That student is not on this phone.</p><a class="back" href="#/classes">‹ Classes</a>`);
  const c = classOf(s);
  const idx = indexPayments(store.list('payments'));
  const now = thisMonth();
  const owed = dueMonths(s, c, idx);
  const amount = dueAmount(s, c, owed);
  const fee = feeFor(s, c);
  const pays = store.paymentsOf(id);
  const lastPaid = pays.length ? pays[pays.length - 1].month : now;
  const end = s.left_month || (lastPaid > now ? lastPaid : now);
  const months = s.start_month ? monthRange(s.start_month, end).reverse() : [];

  const monthRows = months.map((m) => {
    const { status, payment } = statusFor(s, c, m, idx);
    const action = isPaid(status)
      ? `<a class="chip-btn" href="#/pay/${id}/${m}/${payment.kind}">${chip(status, payment)}</a>`
      : status === 'off' ? chip('off')
        : `<button type="button" class="mark ${status} small" data-mark="${m}">Mark paid</button>`;
    return `<li class="month-row ${status}"><span>${esc(monthLabel(m))}</span>${action}</li>`;
  }).join('');

  render(`
    <a class="back" href="#/class/${s.class_id}">‹ ${esc(c?.name || 'Class')}</a>
    <h2 class="page-title">${esc(s.name)}</h2>
    ${s._error ? `<p class="error">${esc(s._error)}</p>` : ''}
    <div class="facts">
      ${s.guardian ? `<p>Parent: ${esc(s.guardian)}</p>` : ''}
      <p>Fee: <strong>${fee !== '' ? `${esc(rupees(fee))}/month` : 'not set'}</strong>${s.monthly_fee !== '' ? ' (own fee)' : ''}</p>
      <p>Joined ${esc(monthLabel(s.start_month))}${s.left_month ? ` · <strong>left after ${esc(monthLabel(s.left_month))}</strong>` : ''}</p>
      ${s.schedule ? `<p>${esc(scheduleSummary(s.schedule))}</p>` : ''}
      ${s.address ? `<p>📍 <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.address)}" target="_blank" rel="noopener">${esc(s.address)}</a></p>` : ''}
      ${s.notes ? `<p class="notes">${esc(s.notes)}</p>` : ''}
    </div>
    <div class="actions two">
      ${s.phone ? `<a class="button" href="${esc(telHref(s.phone))}">📞 Call</a><a class="button secondary" href="#/message-student/${id}">💬 WhatsApp</a>`
    : `<a class="button secondary" href="#/student-edit/${id}">+ Add phone number</a>`}
    </div>
    <section class="dues ${owed.length ? 'owing' : 'clear'}">
      ${owed.length
    ? `<p><strong>${owed.length} month${owed.length > 1 ? 's' : ''} due</strong>: ${esc(monthList(owed))}${amount !== '' ? ` · <strong>${esc(rupees(amount))}</strong>` : ''}</p>
         <a class="button secondary" href="#/message-student/${id}?t=fee">Send fee reminder</a>`
    : '<p><strong>All fees paid</strong> up to this month.</p>'}
    </section>
    <h3 class="section">Month by month</h3>
    <ul class="months">${monthRows || '<li class="empty small">No start month set.</li>'}</ul>
    <p class="center"><a href="#/pay/${id}/${s.start_month || now}/admission" class="link">Record an admission fee</a></p>

    <div class="actions">
      <a class="button secondary" href="#/student-edit/${id}">Edit details</a>
      ${s.left_month
    ? '<button type="button" class="secondary" data-act="rejoin">Rejoin the class</button>'
    : `<details class="leave"><summary class="button secondary">Mark as left</summary>
          <form class="leave-form">
            <label class="field">Last month attending <input type="month" name="left" value="${now}" min="${esc(s.start_month)}" required></label>
            <p class="hint">No fee is due after this month. Their history stays.</p>
            <button type="submit">Confirm: ${esc(s.name)} has left</button>
          </form></details>`}
      ${store.isOwner() ? '<button type="button" class="danger" data-act="delete">Delete student (owner)</button>' : ''}
    </div>
  `, {
    click(e) {
      const b = e.target.closest('[data-mark]');
      if (b) { markPaid(s, c, b.dataset.mark); renderStudent(id); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'rejoin') {
        store.save('students', { ...s, left_month: '' });
        toast(`${s.name} is back in ${c?.name || 'the class'}`);
        renderStudent(id);
      } else if (act === 'delete') {
        if (!confirm(`Delete ${s.name} and all their payments for good?\n\nTo keep their history, use "Mark as left" instead.`)) return;
        store.remove('students', id);
        location.hash = `#/class/${s.class_id}`;
      }
    },
    submit(e) {
      e.preventDefault();
      const left = e.target.elements.left.value;
      if (!left) return;
      store.save('students', { ...s, left_month: left });
      toast(`${s.name} marked as left after ${monthLabel(left)}`, () => store.save('students', { ...s, left_month: '' }));
      renderStudent(id);
    },
  });
}

export { render, setHandlers };

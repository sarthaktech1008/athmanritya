// The class calendar: a month grid drawn from each class's weekly timetable
// (and individual students' own timings), plus one-off changes (extra, moved
// and cancelled classes) and covers. Tap a day for its classes, tap a class to
// move, cancel or hand it over; swipe or ‹ › to change month.

import * as store from './store.js';
import { render, slotsOn, classesOn, slotList } from './views.js';
import { esc, todayIso, thisMonth, monthAdd, monthLong, dateLong } from './format.js';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_PILLS = 3;
const SWIPE_PX = 50;

// Distinct colours that all carry white text at WCAG AA, one per class (by order).
const COLOURS = ['#7a1712', '#0f5e63', '#3b3f9e', '#5b6312', '#7b2d6b', '#7a4a12', '#1d5a8a', '#4a4a4a'];

/** class_id -> colour, stable by the classes' display order. */
function classColours() {
  const out = {};
  store.listClasses().forEach((c, i) => { out[c.class_id] = COLOURS[i % COLOURS.length]; });
  return out;
}

/** A short pill label: "Malhar", "ABC", a student's first name. */
const short = (title) => String(title).split(/[\s-]+/)[0].slice(0, 8);

// Direction of the last month change, so the new month slides in from that side.
let enterFrom = 0;

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function renderCalendar(month = thisMonth(), selected = '') {
  const today = todayIso();
  if (!selected) selected = month === thisMonth() ? today : `${month}-01`;
  const colours = classColours();
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7)); // back to Monday
  const lastDay = new Date(y, m, 0);

  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = iso(d);
    const slots = classesOn(key);
    const pills = slots.slice(0, MAX_PILLS).map((s) => `<span class="pill${s.cover ? ' covered' : ''}${s.state ? ' changed' : ''}" style="--c:${colours[s.classId] || COLOURS[0]}">${esc(short(s.title))}</span>`).join('');
    const more = slots.length > MAX_PILLS ? `<span class="more">+${slots.length - MAX_PILLS}</span>` : '';
    cells.push(`<button type="button" class="cell${d.getMonth() !== m - 1 ? ' other' : ''}${key === today ? ' today' : ''}${key === selected ? ' selected' : ''}"
        data-date="${key}" aria-label="${esc(dateLong(key))}${slots.length ? `, ${slots.length} class${slots.length > 1 ? 'es' : ''}` : ''}">
        <span class="num">${d.getDate()}</span>${pills}${more}</button>`);
    if (i % 7 === 6 && d >= lastDay) break;
  }

  const daySlots = slotsOn(selected);
  const legend = store.listClasses({ includeInactive: false })
    .map((c) => `<span class="legend-item"><span class="dot" style="--c:${colours[c.class_id]}"></span>${esc(String(c.name).split(/[\s-]+/)[0])}</span>`).join('');

  render(`
    <div class="calendar">
      <div class="cal-head">
        <button type="button" class="secondary nav-month" data-step="-1" aria-label="Previous month">‹</button>
        <h2>${esc(monthLong(month))}</h2>
        <button type="button" class="secondary nav-month" data-step="1" aria-label="Next month">›</button>
      </div>
      ${month !== thisMonth() ? '<p class="center"><button type="button" class="link" data-act="today">Back to today</button></p>' : ''}
      <div class="cal-grid">
        ${WEEKDAYS.map((w) => `<span class="wd">${w}</span>`).join('')}
        ${cells.join('')}
      </div>
      <div class="legend">${legend}<span class="legend-item"><span class="dot covered"></span>Another teacher</span></div>
      <p class="center"><a class="link" href="#/cover/all?range=1&date=${selected}">🗓 Away for a few days? Assign a teacher</a></p>
    </div>
    <section class="day-agenda">
      <div class="page-head"><h3 class="section">${esc(dateLong(selected))}${selected === today ? ' · today' : ''}</h3>
        <a class="button secondary small" href="#/session-new?k=extra&d=${selected}">+ Add a class</a></div>
      ${daySlots.length ? `${slotList(daySlots)}<p class="hint">Tap a class to move it, cancel it or ask another teacher.</p>` : '<p class="empty small">No classes.</p>'}
    </section>
  `, {
    click(e) {
      const cell = e.target.closest('.cell');
      if (cell) { location.replace(`#/calendar/${cell.dataset.date.slice(0, 7)}/${cell.dataset.date}`); return; }
      const step = e.target.closest('[data-step]');
      if (step) { goMonth(Number(step.dataset.step)); return; }
      if (e.target.closest('[data-act=today]')) location.replace(`#/calendar/${thisMonth()}/${today}`);
    },
  });

  function goMonth(step) {
    enterFrom = step;
    const next = monthAdd(month, step);
    location.replace(`#/calendar/${next}/${next === thisMonth() ? today : `${next}-01`}`);
  }

  const grid = document.querySelector('.cal-grid');
  if (enterFrom) {
    const from = enterFrom;
    enterFrom = 0;
    grid.style.transition = 'none';
    grid.style.transform = `translateX(${from * 35}%)`;
    grid.style.opacity = '0';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      grid.style.transition = 'transform 180ms ease-out, opacity 180ms ease-out';
      grid.style.transform = '';
      grid.style.opacity = '';
    }));
  }

  // Swipe: left = next month, right = previous; vertical scrolling untouched.
  let x0 = null;
  let y0 = 0;
  let dx = 0;
  let dragging = false;
  let swiped = false;
  grid.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
    dx = 0;
    dragging = false;
    swiped = false;
    grid.style.transition = 'none';
  }, { passive: true });
  grid.addEventListener('touchmove', (e) => {
    if (x0 === null) return;
    const ddx = e.touches[0].clientX - x0;
    const ddy = e.touches[0].clientY - y0;
    if (!dragging) {
      if (Math.abs(ddx) > 10 && Math.abs(ddx) > Math.abs(ddy) * 1.2) dragging = true;
      else if (Math.abs(ddy) > 10) { x0 = null; return; }
    }
    if (dragging) {
      dx = ddx;
      swiped = true;
      grid.style.transform = `translateX(${dx}px)`;
      grid.style.opacity = String(1 - Math.min(Math.abs(dx) / 400, 0.5));
    }
  }, { passive: true });
  const endSwipe = () => {
    if (x0 === null) return;
    x0 = null;
    if (dragging && Math.abs(dx) > SWIPE_PX) {
      grid.style.transition = 'transform 140ms ease-in, opacity 140ms ease-in';
      grid.style.transform = `translateX(${dx < 0 ? -100 : 100}%)`;
      grid.style.opacity = '0';
      setTimeout(() => goMonth(dx < 0 ? 1 : -1), 130);
    } else {
      grid.style.transition = 'transform 180ms ease-out, opacity 180ms ease-out';
      grid.style.transform = '';
      grid.style.opacity = '';
    }
  };
  grid.addEventListener('touchend', endSwipe);
  grid.addEventListener('touchcancel', endSwipe);
  // A finger that swiped must not also "tap" the day it started on.
  grid.addEventListener('click', (e) => {
    if (swiped) { e.stopPropagation(); e.preventDefault(); swiped = false; }
  }, true);
}

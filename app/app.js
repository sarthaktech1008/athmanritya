// Controller: session gate, hash router, header sync status, menu.
import * as store from './store.js';
import { renderToday, renderFees, renderClasses, renderClass, renderStudent, render } from './views.js';
import { renderClassForm, renderStudentForm, renderPaymentForm, renderTemplates, renderTemplateForm } from './forms.js';
import { renderGroupMessage, renderStudentMessage } from './message.js';
import { renderTeachers, renderTeacherForm, renderCoverForm } from './teachers.js';
import { renderCalendar } from './calendar.js';
import { renderSlot, renderSessionForm } from './sessions.js';
import { esc } from './format.js';

// The app's version. Small fixes 1.0.1, small features 1.1.0.
// Shown in the menu; bump it together with CACHE_VERSION in sw.js.
const APP_VERSION = '1.3.0';

const main = document.getElementById('main');
const nav = document.getElementById('nav');
const statusEl = document.getElementById('sync-status');
const menuBtn = document.getElementById('menu-btn');

// ---------- passcode screen ----------

function renderPasscode() {
  nav.hidden = true;
  menuBtn.hidden = true;
  statusEl.hidden = true;
  render(`
    <form class="passcode" autocomplete="off">
      <h2>Enter your passcode</h2>
      <p class="hint">Once per phone.</p>
      <input id="passcode" type="password" autocapitalize="off" spellcheck="false" required>
      <button type="submit">Enter</button>
      <p class="status" role="status" aria-live="polite"></p>
    </form>`, {
    async submit(e) {
      e.preventDefault();
      const out = e.target.querySelector('.status');
      const passcode = e.target.querySelector('#passcode').value.trim();
      if (!passcode) return;
      out.textContent = 'Checking…';
      try {
        const res = await store.callApi('ping', { passcode });
        if (!res.ok) { out.textContent = res.message || 'Rejected.'; return; }
        if (!store.setSession(passcode, res.role)) { out.textContent = 'This phone would not store the passcode. Is private browsing on?'; return; }
        location.hash = '#/today';
        start();
      } catch (err) {
        out.textContent = `Could not reach the server. ${err.message}`;
      }
    },
  });
}

// ---------- router ----------

/** "#/fees/2026-12/due#c-ab12cd34" -> { parts: ['fees','2026-12','due'], query } */
function parseHash() {
  const raw = (location.hash || '#/today').slice(1).split('#')[0];
  const [path, qs] = raw.split('?');
  return { parts: path.replace(/^\/+/, '').split('/').filter(Boolean), query: new URLSearchParams(qs || '') };
}

// Views where she types: a sync never redraws them, and an app update waits.
const FORM_VIEWS = new Set(['class-new', 'class-edit', 'student-new', 'student-edit', 'pay', 'template', 'template-new', 'message', 'message-student', 'teacher-new', 'teacher-edit', 'cover', 'cover-edit', 'session', 'session-new']);
// Views with the fixed Cancel / Save bar at the bottom (instead of the nav).
const BAR_VIEWS = new Set(['class-new', 'class-edit', 'student-new', 'student-edit', 'pay', 'template', 'template-new', 'teacher-new', 'teacher-edit', 'cover', 'cover-edit', 'session', 'session-new']);

function route() {
  if (!store.getPasscode()) return renderPasscode();
  nav.hidden = false;
  menuBtn.hidden = false;
  const { parts, query } = parseHash();
  const [view = 'today', a, b, c] = parts;
  document.body.classList.toggle('in-form', BAR_VIEWS.has(view));
  const tab = { today: 'today', calendar: 'calendar', fees: 'fees', classes: 'classes', class: 'classes', student: 'classes', slot: 'calendar' }[view] || '';
  nav.querySelectorAll('a').forEach((x) => x.classList.toggle('active', x.dataset.view === tab));
  closeDrawer();

  switch (view) {
    case 'today': return renderToday();
    case 'fees': return renderFees(/^\d{4}-\d{2}$/.test(a || '') ? a : undefined, b || 'all');
    case 'classes': return renderClasses();
    case 'class': return renderClass(a);
    case 'class-new': return renderClassForm();
    case 'class-edit': return renderClassForm(a);
    case 'student': return renderStudent(a);
    case 'student-new': return renderStudentForm({ classId: a });
    case 'student-edit': return renderStudentForm({ id: a });
    case 'pay': return renderPaymentForm(a, b, c);
    case 'message': return renderGroupMessage(a, query);
    case 'message-student': return renderStudentMessage(a, query);
    case 'templates': return renderTemplates();
    case 'teachers': return renderTeachers();
    case 'teacher-new': return renderTeacherForm();
    case 'teacher-edit': return renderTeacherForm(a);
    case 'calendar': return renderCalendar(/^\d{4}-\d{2}$/.test(a || '') ? a : undefined, /^\d{4}-\d{2}-\d{2}$/.test(b || '') ? b : '');
    case 'cover': return renderCoverForm({ classId: a, date: query.get('date'), time: query.get('time'), range: query.get('range') === '1' });
    case 'cover-edit': return renderCoverForm({ coverId: a });
    case 'slot': return renderSlot(query);
    case 'session-new': return renderSessionForm({ query });
    case 'session': return renderSessionForm({ id: a });
    case 'template': return renderTemplateForm(a);
    case 'template-new': return renderTemplateForm();
    default: location.replace('#/today'); return undefined;
  }
}

/** After a sync, redraw what is on screen, unless she is typing into a form. */
function refreshIfSafe() {
  const { parts } = parseHash();
  if (FORM_VIEWS.has(parts[0] || 'today')) return;
  if (main.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  const y = window.scrollY;
  const open = [...main.querySelectorAll('details[open]')].map((d) => d.className);
  route();
  open.forEach((cls) => main.querySelector(`details.${cls.split(' ')[0]}`)?.setAttribute('open', ''));
  window.scrollTo(0, y);
}

// ---------- menu ----------

const drawer = document.getElementById('drawer');
const backdrop = document.getElementById('drawer-backdrop');

function openDrawer() {
  drawer.hidden = false;
  backdrop.hidden = false;
  requestAnimationFrame(() => document.body.classList.add('drawer-open'));
  menuBtn.setAttribute('aria-expanded', 'true');
}

function closeDrawer() {
  document.body.classList.remove('drawer-open');
  menuBtn.setAttribute('aria-expanded', 'false');
  drawer.hidden = true;
  backdrop.hidden = true;
}

menuBtn.addEventListener('click', () => (drawer.hidden ? openDrawer() : closeDrawer()));
backdrop.addEventListener('click', closeDrawer);
drawer.querySelector('.drawer-close').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

// ---------- header status ----------

function renderStatus(s) {
  let text;
  let kind;
  if (s.phase === 'syncing') { text = s.pending ? `Saving ${s.pending}…` : 'Syncing…'; kind = 'busy'; }
  else if (s.phase === 'offline') { text = s.pending ? `Offline · ${s.pending} pending` : 'Offline'; kind = 'pending'; }
  else if (s.phase === 'error') { text = 'Sync failed · retry'; kind = 'error'; }
  else if (s.pending) { text = `${s.pending} pending`; kind = 'pending'; }
  else { text = 'All saved'; kind = 'ok'; }
  statusEl.textContent = text;
  statusEl.dataset.kind = kind;
  statusEl.title = s.message || '';

  const box = document.getElementById('notices');
  const lines = [...(s.phase === 'error' && s.message ? [s.message] : []), ...s.notices];
  box.hidden = !lines.length;
  box.innerHTML = lines.length
    ? `${lines.map((n) => `<p>${esc(n)}</p>`).join('')}<button type="button" class="link">Dismiss</button>`
    : '';
}

statusEl.addEventListener('click', () => store.sync());
document.getElementById('notices').addEventListener('click', (e) => {
  if (e.target.closest('button')) {
    store.dismissNotices();
    document.getElementById('notices').hidden = true;
  }
});
document.getElementById('sign-out').addEventListener('click', () => {
  closeDrawer();
  if (!confirm('Sign out on this phone? Anything not yet saved to the sheet stays here.')) return;
  store.clearSession();
  route();
});

// ---------- start ----------

let started = false;
function start() {
  route();
  if (!store.getPasscode()) return;
  document.getElementById('role').textContent = `${store.isOwner() ? 'Owner' : 'Signed in'} · v${APP_VERSION}`;
  statusEl.hidden = false;
  if (!started) {
    started = true;
    window.addEventListener('hashchange', route);
    let lastSynced = store.syncedAt();
    store.onChange((s) => {
      renderStatus(s);
      if (s.phase === 'idle' && store.syncedAt() !== lastSynced) {
        lastSynced = store.syncedAt();
        refreshIfSafe();
      }
    });
  }
  renderStatus(store.getStatus());
  store.startAutoSync(); // triggers: back online, back to foreground, retry backoff
  store.sync(); // trigger: app open
}

// ---------- offline shell ----------

// The service worker caches the app so it opens with no signal. When a new
// version is deployed it takes over on the next open; reload then, but never
// while a form is open (that would throw away what is being typed).
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloadPending = false;
  const reloadIfSafe = () => {
    if (FORM_VIEWS.has(parseHash().parts[0] || '')) { reloadPending = true; return; }
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) reloadIfSafe(); // first install: nothing to refresh
  });
  window.addEventListener('hashchange', () => { if (reloadPending) reloadIfSafe(); });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.error('Service worker failed', err));
  });
}

start();

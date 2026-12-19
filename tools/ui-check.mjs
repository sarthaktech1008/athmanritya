// Clicks through the app in headless Chrome against tools/dev-server.cjs and
// saves screenshots. Fails on any page error.
//   node tools/dev-server.cjs 8780 --demo &
//   node tools/ui-check.mjs http://localhost:8780 /tmp/shots
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const [base = 'http://localhost:8780', outDir = path.join(tmpdir(), 'nritya-shots')] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9341;
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'nr-'))}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
for (let i = 0; i < 50 && !ws; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = list.find((t) => t.type === 'page');
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
  } catch { await sleep(200); }
}
await new Promise((r) => ws.addEventListener('open', r));
let n = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
});
const send = (method, params = {}) => new Promise((r) => { const id = ++n; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(`${expr}\n${r.result.exceptionDetails.exception?.description}`);
  return r.result?.result?.value;
};
let shot = 0;
const snap = async (name) => {
  await sleep(250);
  const { result } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  const file = path.join(outDir, `${String(++shot).padStart(2, '0')}-${name}.png`);
  writeFileSync(file, Buffer.from(result.data, 'base64'));
  console.log('shot', file);
};
const go = async (hash) => { await js(`location.hash = ${JSON.stringify(hash)}`); await sleep(250); };
const text = () => js('document.querySelector("main").innerText');
const status = () => js('document.getElementById("sync-status").textContent');
const assert = (cond, msg) => { if (!cond) throw new Error(`ASSERT: ${msg}`); console.log('ok  ', msg); };
const waitFor = async (expr, what, ms = 5000) => { for (let t = 0; t < ms; t += 100) { if (await js(expr)) return; await sleep(100); } throw new Error(`timeout: ${what}`); };

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 860, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: `${base}/` });
await waitFor(`Boolean(document.querySelector('#passcode'))`, 'passcode screen');
await snap('passcode');
await js(`document.querySelector('#passcode').value='usr'; document.querySelector('form').requestSubmit()`);
await waitFor(`document.getElementById('sync-status').textContent === 'All saved'`, 'first sync');
await go('#/today');
await snap('today');
assert(/today's classes/i.test(await text()), 'Today renders');

await go('#/fees');
await snap('fees');
const before = await js(`document.querySelectorAll('[data-mark]').length`);
assert(before > 0, `Fees shows ${before} due students`);
await js(`document.querySelector('[data-mark]').click()`);
await sleep(200);
assert(await js(`!document.getElementById('toast').hidden`), 'Mark paid shows a toast with Undo');
await waitFor(`document.getElementById('sync-status').textContent === 'All saved'`, 'payment synced');
const sheet = await (await fetch(`${base}/__sheet`)).json();
const payRows = sheet.Payments.slice(1).filter((r) => r.some((v) => v !== ''));
console.log('     Payments rows in sheet:', payRows.length);
await go('#/fees/2026-12/due');
await snap('fees-due');

// Offline: mark paid with the endpoint unreachable, then come back.
await fetch(`${base}/__offline`);
await go('#/fees');
await js(`document.querySelector('[data-mark]').click()`);
await waitFor(`/pending|failed/i.test(document.getElementById('sync-status').textContent)`, 'pending while offline');
console.log('     status while offline:', await status());
await snap('offline-pending');
await fetch(`${base}/__online`);
await js(`document.getElementById('sync-status').click()`);
await waitFor(`document.getElementById('sync-status').textContent === 'All saved'`, 'synced after reconnect');
const sheet2 = await (await fetch(`${base}/__sheet`)).json();
const payRows2 = sheet2.Payments.slice(1).filter((r) => r.some((v) => v !== ''));
assert(payRows2.length === payRows.length + 1, 'offline payment reached the sheet after reconnecting');

await go('#/classes');
await snap('classes');
const classId = await js(`document.querySelector('.class-card').getAttribute('href').split('/').pop()`);
await go(`#/class/${classId}`);
await snap('class');
assert(/past students/i.test(await text()), 'left student is under Past students');
const studentId = await js(`document.querySelector('.student-row').getAttribute('href').split('/').pop()`);
await go(`#/student/${studentId}`);
await snap('student');
await go(`#/message/${classId}`);
await snap('message-group');
const msg = await js(`document.querySelector('textarea[name=text]').value`);
assert(/Malhar/.test(msg) && !/\{class\}/.test(msg), 'group template is filled in');
await go(`#/message-student/${studentId}?t=fee`);
await snap('message-student');
await go(`#/class-edit/${classId}`);
await snap('class-form');
await go(`#/student-new/${classId}`);
await snap('student-form');

// Add a student through the form, with an admission fee.
await js(`(() => { const f = document.querySelector('main form'); f.elements.name.value = 'Form Kid'; f.elements.phone.value = '09876543210'; f.elements.adm.checked = true; f.elements.adm.dispatchEvent(new Event('change', {bubbles:true})); f.requestSubmit(); })()`);
await sleep(300);
assert((await text()).includes('Form Kid'), 'new student saved and opened');
await waitFor(`document.getElementById('sync-status').textContent === 'All saved'`, 'new student synced');
const sheet3 = await (await fetch(`${base}/__sheet`)).json();
const st = sheet3.Students;
const row = st.find((r) => r.includes('Form Kid'));
assert(row && row[st[0].indexOf('phone')] === '09876543210', 'phone with leading 0 reached the sheet unchanged');
assert(sheet3.Payments.some((r) => r.includes('Form Kid') && r.includes('admission')), 'admission payment recorded');

// Mark a student as left from their page.
await js(`document.querySelector('details.leave summary').click()`);
await js(`document.querySelector('.leave-form').requestSubmit()`);
await sleep(200);
assert((await text()).includes('left after'), 'mark as left works');
await snap('student-left');

// User role must not see Delete.
assert(!(await text()).includes('Delete student'), 'user role sees no Delete');
await go('#/templates');
await snap('templates');
await go(`#/pay/${studentId}/2026-12/fee`);
await snap('payment-form');

// Hand a class to an alternate teacher.
await go(`#/cover/${classId}`);
await snap('cover-form');
const coverText = await js(`document.querySelector('textarea[name=text]').value`);
assert(/Riya/.test(coverText) && /Malhar/.test(coverText) && !/\{/.test(coverText), 'cover message is filled in');
await js(`document.querySelector('[data-act=save-only]').click()`);
await sleep(300);
assert(/taken by another teacher/i.test(await text()), 'class page lists the cover');
await snap('class-with-cover');
await waitFor(`document.getElementById('sync-status').textContent === 'All saved'`, 'cover synced');
const sheet4 = await (await fetch(`${base}/__sheet`)).json();
assert(sheet4.Covers.some((r) => r.includes('Riya Sub')), 'cover reached the sheet with the teacher name');
await go('#/teachers');
await snap('teachers');
await go('#/fees');
assert(/your share/i.test(await text()), 'Fees shows your share (ABC keeps part of the fee)');

// The class calendar, drawn from the timetables.
await go('#/calendar/2026-12/2026-12-21');
await snap('calendar');
const pills = await js(`[...document.querySelectorAll('.cell:not(.other) .pill')].length`);
assert(pills >= 20, `calendar shows the month's classes (${pills} pills)`);
assert(/Malhar/.test(await js(`document.querySelector('.day-agenda').innerText`)), 'Monday 21 Dec lists Malhar');
assert(/taken by riya/i.test(await js(`document.querySelector('.day-agenda').innerText`)), 'the cover shows on that day');
await js(`document.querySelector('.cell[data-date="2026-12-22"]').click()`);
await sleep(300);
assert(/ABC/.test(await js(`document.querySelector('.day-agenda').innerText`)) && (await js(`document.querySelectorAll('.day-agenda .agenda > li').length`)) >= 2, 'Tuesday lists both ABC classes');
await snap('calendar-tuesday');
await go('#/calendar/2026-10');
const octMalhar = await js(`[...document.querySelectorAll('.cell:not(.other) .pill')].filter(p => p.textContent === 'Malhar').length`);
assert(octMalhar === 0, 'no Malhar classes in a "no class" month');

if (errors.length) { console.log('PAGE ERRORS:\n' + errors.join('\n')); process.exitCode = 1; } else console.log('no page errors');
ws.close();
chrome.kill();

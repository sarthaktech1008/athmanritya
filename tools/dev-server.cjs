// Local test server: serves app/ and answers the sync POSTs with the real
// api/*.gs code running on an in-memory sheet (tools/gas-harness.js).
//   node tools/dev-server.cjs [port] [--demo]
// Passcodes: "own" (owner) and "usr" (user). --demo fills in made-up students.
// Nothing here touches Google.
const http = require('http'), fs = require('fs'), path = require('path');
const { load } = require('./gas-harness.cjs');

const port = Number(process.argv.find((a) => /^\d+$/.test(a)) || 8780);
const appDir = path.join(__dirname, '..', 'app');
const h = load();
if (process.argv.includes('--demo')) demo(h);

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/exec')) {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (global.offline) { req.socket.destroy(); return; }
      const out = h.ctx.doPost({ postData: { contents: body } }).getContent();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(out);
    });
    return;
  }
  if (req.url === '/__offline') { global.offline = true; res.end('offline'); return; }
  if (req.url === '/__online') { global.offline = false; res.end('online'); return; }
  if (req.url === '/__sheet') { res.end(JSON.stringify(Object.fromEntries(Object.entries(h.sheets).map(([k, s]) => [k, s._grid()])))); return; }
  const file = path.join(appDir, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!file.startsWith(appDir) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  let data = fs.readFileSync(file);
  if (file.endsWith('store.js')) data = String(data).replace(/export const API_URL = '[^']*';/, `export const API_URL = 'http://localhost:${port}/exec';`);
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(data);
}).listen(port, () => console.log(`http://localhost:${port}/  (passcodes: own / usr)`));

function demo(h) {
  const id = () => require('crypto').randomBytes(4).toString('hex');
  const { classes } = h.post({ op: 'pull', passcode: 'own' });
  const [a, b, c, ind] = classes;
  const students = [];
  const payments = [];
  const add = (cls, name, start, phone = '', extra = {}) => { const s = { student_id: id(), name, class_id: cls.class_id, start_month: start, phone, ...extra }; students.push(s); return s; };
  const pay = (s, months, kind = 'fee') => months.forEach((m) => payments.push({ payment_id: id(), student_id: s.student_id, month: m, kind, amount: 1200, paid_on: `${m}-05` }));
  const all = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
  pay(add(a, 'Asha Demo', '2026-07', '9876543210'), all);
  pay(add(a, 'Bina Sample', '2026-07', '+91 98765 43211'), all.slice(0, 4));
  const k = add(a, 'Kavya Test', '2026-09'); pay(k, ['2026-09'], 'admission'); pay(k, ['2026-11']);
  add(a, 'Left Example', '2026-07', '', { left_month: '2026-08' });
  pay(add(b, 'Diya Demo', '2026-07', '9000000001'), all.slice(0, 5));
  add(b, 'Esha Sample', '2026-10');
  add(c, 'Gita Demo', '2026-11');
  add(ind, 'Home Student', '2026-08', '9000000002', { monthly_fee: 3000, schedule: 'Tue 07:00-08:00, Sat 07:00-08:00', address: 'Saheed Nagar, Bhubaneswar' });
  h.post({ op: 'push', passcode: 'own',
    classes: [
      { ...a, monthly_fee: 1200, admission_fee: 1000, schedule: 'Wed 17:00-18:30, Sat 16:00-17:30', place: 'Studio, Cuttack', whatsapp_link: 'https://chat.whatsapp.com/demo', months_off: '2026-10' },
      { ...b, monthly_fee: 1000, schedule: 'Sun 10:00-11:30' }, { ...c, monthly_fee: 1500, schedule: 'Tue 18:00-19:00, Fri 18:00-19:00' }, ind],
    students, payments });
}

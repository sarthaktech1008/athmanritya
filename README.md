# Dance Classes

A private register for a dance teacher: classes, students, timings and **monthly fees**, with one-tap calls and WhatsApp messages. It replaces `Fees.xlsx`. See [SPEC.md](SPEC.md) for what it does and why.

- `app/`: the phone app. Plain static files, served by GitHub Pages and installed from Chrome. It works offline.
- `api/`: the sync endpoint. Apps Script, pushed with `clasp`. It writes to a Google Sheet in the owner's Drive.
- `tools/`: local test kit. `test-api.cjs` tests the endpoint, `dev-server.cjs` runs the whole app against a fake in-memory sheet, and `ui-check.mjs` clicks through it in headless Chrome.

**This repo is public** (GitHub Pages). Never commit student names, phone numbers or fee data. `.gitignore` blocks `*.xlsx` and `*.csv`.

## One-time setup

1. **Apps Script API on**: turn it on at script.google.com/home/usersettings. `clasp push` fails without it.
2. **Create the script**: from `api/`, run `clasp create --type standalone --title "dance-classes-api" --rootDir .`. Check that `api/.clasp.json` has `"rootDir": "."`.
3. `clasp push`, then open the project in the editor and run **`setupProject()`**. Approve the Sheets permission. This step:
   - creates the "Dance Class Register" Spreadsheet, with tabs Classes, Students, Payments, Templates and Fees grid
   - adds the four classes and the message templates
   - generates `OWNER_PASSCODE` and `USER_PASSCODE`. Read them in Project Settings → Script Properties.
4. Run `code_selfTest()`. The log should show `owner`, `user` and a rejection.
5. **Deploy once**: Deploy → New deployment → Web app. Set Execute as **Me** and Who has access **Anyone**. Copy the `/exec` URL into `API_URL` in `app/store.js`, and write the deployment ID below.
6. **GitHub Pages**: push to `main`. Then go to Settings → Pages → Source: **GitHub Actions**. The workflow publishes `app/`.
7. **Import Fees.xlsx**: open it in Google Sheets and copy Sheet1 into the register as a tab named `_import`. Run `migrate_run()`, then delete `_import`.
8. **On her phone**: open the Pages URL in Chrome → ⋮ → Add to Home screen / Install. Enter the user passcode once.

Deployment ID: `(fill in after step 5)`

## Changing things

- **App**: edit `app/`. **Bump `CACHE_VERSION` in `app/sw.js`** together with `APP_VERSION` in `app/app.js`, then push. If you forget, the phone keeps the old app.
- **Endpoint**: `clasp push`, then **update the existing deployment** (`clasp deployments`, then `clasp update-deployment <id>`, or Manage deployments → Edit → New version). Never create a new deployment: it gets a new URL, and the app would keep working while silently syncing nothing.
- **Before shipping**: `node tools/test-api.cjs`, then `node tools/dev-server.cjs 8780 --demo &` and `node tools/ui-check.mjs`.

## Good to know

- The endpoint URL is public and the passcode is its only gate. Keep passcodes long and generated. Anyone with one can read and change the register.
- Her phone holds a full copy of the register in `localStorage`. The Sheet is the permanent record.
- Columns can be reordered or added in the Sheet by hand, and the app copes. Rows typed by hand into Students are picked up: give them a `name`, `class_name` and `start_month`.
- **Fees grid** is rebuilt on every sync. Don't edit it.
- `class_name` and `student_name` are written by the endpoint for readability. To move a student, change `class_id` or use the app.

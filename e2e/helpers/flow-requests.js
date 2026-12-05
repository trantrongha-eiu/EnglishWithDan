// @ts-check
/**
 * What each action sends to the server, recorded once per flow in
 * e2e/fixtures/flow-requests/<spec>.json. The specs used to compare these
 * requests with the old static pages (…html?legacy=1), retired 2026-12-04;
 * the recorded lists were checked against those pages before they went, so a
 * change here is a change in what the app sends.
 *
 * Record (or re-record after an intended change): E2E_RECORD_FLOWS=1 npx
 * playwright test <spec> -g "sends" --workers=1, then review the JSON diff.
 */
const fs = require('fs');
const path = require('path');
const { expect } = require('@playwright/test');

const DIR = path.join(__dirname, '..', 'fixtures', 'flow-requests');

function expectRecordedRequests(spec, name, log) {
  const file = path.join(DIR, `${spec}.json`);
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  if (process.env.E2E_RECORD_FLOWS) {
    all[name] = log;
    const sorted = Object.fromEntries(Object.keys(all).sort().map((k) => [k, all[k]]));
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(sorted, null, 2) + '\n');
    return;
  }
  if (!(name in all)) throw new Error(`${spec}: no recorded requests for "${name}" (run with E2E_RECORD_FLOWS=1)`);
  expect(log).toEqual(all[name]);
}

module.exports = { expectRecordedRequests };

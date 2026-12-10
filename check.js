// Checks Aerial Arts NYC's public Mindbody schedule for open spots
// and sends a phone notification through ntfy.sh when one opens up.
// Uses only the public schedule page – no login needed.

const { chromium } = require('playwright');
const fs = require('fs');

// ---- The classes to watch (edit this list) ----
const WATCH = [
  { date: '2027-01-09', time: '10:50 AM', name: 'Intermediate Silks' },
  { date: '2027-01-18', time: '8:20 PM',  name: 'Intermediate Rope' },
  { date: '2027-02-01', time: '8:20 PM',  name: 'Intermediate Rope' },
  { date: '2027-01-09', time: '1:10 PM',  name: 'Intermediate Rope' },  // TEST: has open spots – remove after testing
];

const SCHEDULE_URL =
  'https://go.mindbodyonline.com/book/widgets/schedules/view/4b72591d2dd/schedule';
const BARK_KEY = process.env.BARK_KEY;       // set as a GitHub secret (optional)
const NTFY_TOPIC = process.env.NTFY_TOPIC;   // set as a GitHub secret (optional)
const STATE_FILE = 'state/last.json';        // remembers what was already announced

const MONTHS = ['January','February','March','April','May','June','July',
  'August','September','October','November','December'];
const TIME_RE = /^\d{1,2}:\d{2} (AM|PM)$/;
const DAY_RE = /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, [A-Z][a-z]{2} \d{1,2}$/;

function dayHeading(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const opt = { timeZone: 'UTC' };
  return dt.toLocaleDateString('en-US', { ...opt, weekday: 'long' }) + ', ' +
         dt.toLocaleDateString('en-US', { ...opt, month: 'short', day: 'numeric' });
}

// Take only the section of the page for one day ("Monday, Jan 18"),
// split it into class cards and find the status of each.
function parseCards(text, heading) {
  let lines = text.split('\n').map(s => s.trim()).filter(Boolean);
  const start = lines.indexOf(heading);
  if (start === -1) return [];
  lines = lines.slice(start + 1);
  const end = lines.findIndex(l => DAY_RE.test(l));
  if (end !== -1) lines = lines.slice(0, end);
  const cards = [];
  for (let i = 0; i < lines.length; i++) {
    if (!TIME_RE.test(lines[i])) continue;
    let j = i + 1;
    while (j < lines.length && !TIME_RE.test(lines[j])) j++;
    const block = lines.slice(i, j);
    // block: [time, duration, name, teacher, ..., status]
    const status = block.includes('Book') ? 'open'
      : block.some(l => /waitlist/i.test(l)) ? 'waitlist'
      : block.includes('Full') ? 'full'
      : 'unknown';
    cards.push({ time: block[0], name: block[2], status });
  }
  return cards;
}

async function gotoDate(page, isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const wantHeader = `${MONTHS[m - 1]} ${y}`;
  await page.goto(SCHEDULE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const calendarBtn = page.getByRole('button', { name: 'Open calendar' });
  await calendarBtn.waitFor({ timeout: 45000 });
  await page.waitForTimeout(1000);
  await calendarBtn.click();
  for (let k = 0; k < 24; k++) {
    if (await page.getByText(wantHeader, { exact: true }).count()) break;
    await page.getByRole('button', { name: 'Next month' }).click();
    await page.waitForTimeout(300);
  }
  await page.locator('button.MuiPickersDay-root:not(.MuiPickersDay-hiddenDaySpacingFiller)')
    .filter({ hasText: new RegExp(`^${d}$`) }).first().click();
  await page.getByRole('button', { name: 'Apply' }).click();
  const heading = dayHeading(isoDate);
  await page.getByText(heading, { exact: true }).first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  // Evening classes sit behind "Show more": keep clicking until the next day starts
  for (let k = 0; k < 10; k++) {
    const lines = (await page.locator('body').innerText()).split('\n').map(s => s.trim());
    if (lines.slice(lines.indexOf(heading) + 1).some(l => DAY_RE.test(l))) break;
    const more = page.getByText('Show more', { exact: true });
    if (!(await more.count())) break;
    await more.first().click();
    await page.waitForTimeout(1200);
  }
}

// Sends the alert to every service that has a secret set (Bark and/or ntfy).
async function notify(title, message) {
  if (!BARK_KEY && !NTFY_TOPIC) {
    console.log('  NOT SENT: neither BARK_KEY nor NTFY_TOPIC is set');
    return;
  }
  if (BARK_KEY) {
    try { await notifyBark(title, message); }
    catch (e) { console.log('  Bark: failed: ' + e.message); }
  }
  if (NTFY_TOPIC) {
    try { await notifyNtfy(title, message); }
    catch (e) { console.log('  ntfy: failed: ' + e.message); }
  }
}

async function notifyBark(title, message) {
  // Accept either the key alone or a pasted "https://api.day.app/KEY/..." link
  const key = BARK_KEY.trim().replace(/^https?:\/\/api\.day\.app\//i, '').split('/')[0];
  const res = await fetch('https://api.day.app/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      device_key: key,
      title,
      body: message,
      level: 'timeSensitive',   // shows even when a Focus mode is on (if allowed)
      sound: 'alarm',
      group: 'Class alerts',
    }),
  });
  const data = await res.json().catch(() => ({}));
  console.log(`  Bark: answered ${res.status}${data.message ? ' (' + data.message + ')' : ''}`);
}

async function notifyNtfy(title, message) {
  // Accept either "my-topic" or a pasted "https://ntfy.sh/my-topic"
  const topic = NTFY_TOPIC.trim().replace(/^https?:\/\/ntfy\.sh\//i, '').replace(/\/+$/, '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(topic)) {
    console.log('  NOT SENT: the NTFY_TOPIC secret may only contain letters, numbers, - and _ ' +
                '(no spaces, dots or slashes)');
    return;
  }
  const res = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
    method: 'POST',
    body: message,
    headers: { Title: title, Priority: 'high', Tags: 'tada' },
  });
  // (Logs of a public repo are public, so only the topic's length is printed.)
  console.log(`  ntfy: sent to a ${topic.length}-character topic, answered ${res.status}`);
}

(async () => {
  const today = new Date().toISOString().slice(0, 10);
  // A run you start by hand ("Run workflow") always alerts, so you can test it.
  const manual = process.env.RUN_EVENT === 'workflow_dispatch';
  const state = !manual && fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE)) : {};
  const browser = await chromium.launch();
  const page = await browser.newPage({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
               '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 1000 },
  });
  let failures = 0;

  for (const w of WATCH) {
    const key = `${w.date} ${w.time} ${w.name}`;
    if (w.date < today) { console.log(`${key}: past, skipping`); continue; }
    try {
      await gotoDate(page, w.date);
      const cards = parseCards(await page.locator('body').innerText(), dayHeading(w.date));
      const card = cards.find(c => c.time === w.time && c.name === w.name);
      const status = card ? card.status : 'not-found';
      console.log(`${key}: ${status}`);

      if (status === 'open') {   // alert on every run while a spot is open
        await notify('Spot open! ' + w.name,
          `${w.name} on ${w.date} at ${w.time} has a spot.`);
      }
      if (status === 'not-found' && state[key] !== 'not-found') {
        await notify('Class not found', `${key} is not on the schedule (cancelled or moved?).`);
      }
      state[key] = status;
    } catch (e) {
      failures++;
      console.log(`${key}: ERROR ${e.message.split('\n')[0]}`);
      try {
        console.log('  page title: ' + (await page.title()));
        console.log('  page text: ' + (await page.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' | '));
      } catch {}
    }
  }
  await browser.close();
  fs.mkdirSync('state', { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  if (failures === WATCH.length) process.exit(1);   // makes GitHub email you if the page changes
})();

module.exports = { parseCards };

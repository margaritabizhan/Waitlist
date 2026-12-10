// Checks Aerial Arts NYC's public Mindbody schedule for open spots in the
// classes listed in watchlist.json, and sends a Bark notification to your
// phone while one has a spot. Also sends a daily summary at 9 AM New York time.
// Uses only the public schedule page – no login needed.

const { chromium } = require('playwright');
const fs = require('fs');

// The classes to watch live in watchlist.json – edit that file, not this one.
const WATCHLIST_FILE = 'watchlist.json';
const SUMMARY_HOUR = 9;                      // daily summary after 9 AM New York time
const TIME_ZONE = 'America/New_York';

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

// Sends a notification. kind = 'alert' (urgent, alarm sound) or 'summary' (quiet).
async function notify(title, message, kind = 'alert') {
  if (!BARK_KEY) {
    console.log('  NOT SENT: the BARK_KEY secret is missing or empty');
  } else {
    try { await notifyBark(title, message, kind); }
    catch (e) { console.log('  Bark: failed: ' + e.message); }
  }
  // ntfy is switched off for now. To turn it back on, remove the // from the 4 lines below.
  // if (NTFY_TOPIC) {
  //   try { await notifyNtfy(title, message); }
  //   catch (e) { console.log('  ntfy: failed: ' + e.message); }
  // }
}

async function notifyBark(title, message, kind) {
  // Accept either the key alone or a pasted "https://api.day.app/KEY/..." link
  const key = BARK_KEY.trim().replace(/^https?:\/\/api\.day\.app\//i, '').split('/')[0];
  const style = kind === 'summary'
    ? { level: 'active', group: 'Daily summary' }
    : { level: 'timeSensitive', sound: 'alarm', group: 'Class alerts' }; // shows during Focus (if allowed)
  const res = await fetch('https://api.day.app/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ device_key: key, title, body: message, ...style }),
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

// Current date ("2027-01-09") and hour (0–23) in New York.
function nyNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

// "2027-01-09" -> "Sat Jan 9"
function shortDate(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US',
    { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
}

// Reads watchlist.json and separates valid entries from ones with mistakes.
function loadWatchlist() {
  const raw = JSON.parse(fs.readFileSync(WATCHLIST_FILE, 'utf8'));
  if (!Array.isArray(raw)) throw new Error('the file must be a list: [ {...}, {...} ]');
  const valid = [], problems = [];
  raw.forEach((e, i) => {
    const where = `entry ${i + 1}`;
    const date = String(e.date || '').trim();
    // "08:20pm" / "8:20 pm" -> "8:20 PM", the way the schedule shows it
    const time = String(e.time || '').trim().toUpperCase()
      .replace(/\s*(AM|PM)$/, ' $1').replace(/^0(\d)/, '$1');
    const name = String(e.class || '').trim();
    const [y, m, d] = date.split('-').map(Number);
    const real = new Date(Date.UTC(y, m - 1, d));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) {
      problems.push(`${where}: date "${e.date}" should look like 2027-01-18`);
    } else if (!TIME_RE.test(time)) {
      problems.push(`${where}: time "${e.time}" should look like 8:20 PM`);
    } else if (!name) {
      problems.push(`${where}: "class" is missing`);
    } else {
      valid.push({ date, time, name });
    }
  });
  return { valid, problems };
}

const LABELS = {
  open: 'OPEN, book now!', full: 'Full', waitlist: 'Waitlist only',
  'not-found': 'Not on the schedule', unknown: 'Unclear', error: "Couldn't check",
};

(async () => {
  const now = nyNow();
  // A run you start by hand ("Run workflow") always sends the daily summary, so you can test it.
  const manual = process.env.RUN_EVENT === 'workflow_dispatch';
  const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE)) : {};
  const saveState = () => {
    fs.mkdirSync('state', { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  };

  // 1. Read the watchlist
  let watch, problems;
  try {
    ({ valid: watch, problems } = loadWatchlist());
  } catch (e) {
    console.log(`watchlist.json can't be read: ${e.message}`);
    if (manual || state.watchlistError !== e.message) {
      await notify('Watchlist problem', `watchlist.json can't be read: ${e.message}`);
    }
    state.watchlistError = e.message;
    saveState();
    process.exit(1);
  }
  delete state.watchlistError;
  problems.forEach(p => console.log('watchlist.json ' + p));
  const problemsKey = problems.join('\n');
  if (problems.length && (manual || state.watchlistProblems !== problemsKey)) {
    await notify('Watchlist problem', 'Fix these in watchlist.json (skipped until then):\n' + problemsKey);
  }
  state.watchlistProblems = problemsKey;

  const upcoming = watch.filter(w => w.date >= now.date)
                        .sort((a, b) => a.date.localeCompare(b.date));
  watch.filter(w => w.date < now.date)
       .forEach(w => console.log(`${w.date} ${w.time} ${w.name}: past, skipping`));

  // 2. Check each upcoming class (each date's page is loaded once)
  const results = [];
  let failures = 0;
  if (upcoming.length) {
    const browser = await chromium.launch();
    const page = await browser.newPage({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
                 '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 1000 },
    });
    for (const date of [...new Set(upcoming.map(w => w.date))]) {
      let cards = null;
      try {
        await gotoDate(page, date);
        cards = parseCards(await page.locator('body').innerText(), dayHeading(date));
      } catch (e) {
        console.log(`${date}: ERROR ${e.message.split('\n')[0]}`);
        try {
          console.log('  page title: ' + (await page.title()));
          console.log('  page text: ' + (await page.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' | '));
        } catch {}
      }
      for (const w of upcoming.filter(x => x.date === date)) {
        const key = `${w.date} ${w.time} ${w.name}`;
        let status = 'error';
        if (cards) {
          const card = cards.find(c => c.time === w.time && c.name.toLowerCase() === w.name.toLowerCase());
          status = card ? card.status : 'not-found';
        } else {
          failures++;
        }
        console.log(`${key}: ${status}`);
        results.push({ ...w, status });

        if (status === 'open') {   // alert on every run while a spot is open
          await notify('Spot open! ' + w.name, `${w.name} on ${shortDate(w.date)} at ${w.time} has a spot.`);
        }
        if (status === 'not-found' && state[key] !== 'not-found') {
          await notify('Class not found',
            `${w.name} on ${shortDate(w.date)} at ${w.time} is not on the schedule. ` +
            'Check the spelling in watchlist.json, or the class was cancelled or moved.');
        }
        if (status !== 'error') state[key] = status;
      }
    }
    await browser.close();
  }

  // 3. Daily summary (first run after 9 AM New York time, or any manual run)
  if (manual || (now.hour >= SUMMARY_HOUR && state.lastSummary !== now.date)) {
    const lines = results.map(r =>
      `• ${shortDate(r.date)} · ${r.time} · ${r.name}: ${LABELS[r.status] || r.status}`);
    const body = lines.length
      ? `Watching ${lines.length} class${lines.length === 1 ? '' : 'es'}:\n${lines.join('\n')}`
      : 'Nothing to watch: watchlist.json is empty or all its classes have passed.';
    await notify('Daily class watch', body + (problems.length ? '\n\n⚠️ watchlist.json has mistakes.' : ''), 'summary');
    console.log('daily summary sent');
    if (!manual) state.lastSummary = now.date;
  }

  saveState();
  if (upcoming.length && failures === upcoming.length) process.exit(1);   // GitHub emails you if the page changes
})();

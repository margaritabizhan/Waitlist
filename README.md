# Aerial Arts NYC class checker

Every 15 minutes, GitHub opens the studio's public Mindbody schedule, looks at the
classes listed in `check.js`, and sends a notification to your phone on every check
while one of them shows a **Book** button (i.e. has an open spot). No login or password is used.

Watching:
- Sat Jan 9, 10:50 AM, Intermediate Silks
- Mon Jan 18, 8:20 PM, Intermediate Rope
- Mon Feb 1, 8:20 PM, Intermediate Rope

## Setup (about 10 minutes)

1. **Phone app:** install **ntfy** (free, iOS and Android). Tap **+** and subscribe
   to a topic with a long, hard-to-guess name, e.g. `aerial-rope-k7q2m9xw`.
   Anyone who knows the name can read it, so don't use something obvious.
2. **GitHub:** sign up at github.com if needed, then create a new repository
   (choose **Public**: scheduled runs are free and unlimited there; the topic
   name stays secret either way).
3. Upload these files with **Add file → Upload files**, keeping the folder structure:
   - `check.js`
   - `README.md`
   - `.github/workflows/check.yml`
   (If the `.github` folder is hidden when you drag files, create the file in GitHub
   with **Add file → Create new file** and type `.github/workflows/check.yml` as the name,
   then paste the contents.)
4. **Settings → Secrets and variables → Actions → New repository secret**
   Name: `NTFY_TOPIC`, Value: your topic name from step 1.
5. **Actions** tab → enable workflows if asked → **Check class availability** →
   **Run workflow**. After about 2 minutes, open the run: the log should show each class
   and its status (`full`, `open`, ...).

## What you'll get
- "Spot open! Intermediate Rope ...": book it in your Mindbody app or on the studio site. Book fast!
- "Class not found": the class was cancelled or moved.
- If the check breaks (e.g. Mindbody redesigns the page), GitHub emails you that the
  workflow failed.

## Changing classes
Edit the `WATCH` list at the top of `check.js` (date as YYYY-MM-DD, time and name
exactly as shown on the schedule). Past dates are skipped automatically.

## Stopping
Actions tab → Check class availability → **⋯ → Disable workflow**.

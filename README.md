# Aerial Arts NYC class checker

Every 15 minutes, GitHub opens the studio's public Mindbody schedule and checks the
classes listed in `watchlist.json`. While one of them has an open spot, you get a
Bark notification on your iPhone on every check. Every morning after 9 AM (New York
time) you also get a summary of everything being watched. No login or password is used.

## Adding or removing classes

Edit **`watchlist.json`** (on GitHub: open the file → pencil ✏️ → Commit changes).
Each class is one line inside the square brackets:

```json
[
  { "date": "2027-01-09", "time": "10:50 AM", "class": "Intermediate Silks" },
  { "date": "2027-01-18", "time": "8:20 PM",  "class": "Intermediate Rope" }
]
```

Rules:
- `date`: year-month-day, e.g. `2027-01-18`
- `time`: as on the schedule, e.g. `8:20 PM` (`8:20pm` also works)
- `class`: the class name exactly as on the schedule (capitals don't matter)
- Every line except the **last** ends with a comma.
- Classes whose date has passed are skipped automatically; you can delete them any time.

If you make a mistake, Bark tells you what to fix. A class that isn't on the schedule
(typo, or cancelled) also gets a "Class not found" notification.

## Notifications

| Notification | When |
|---|---|
| **Spot open! …** (alarm sound) | Every check while a watched class has a spot |
| **Daily class watch** (quiet) | First check after 9 AM New York time, plus every manual run |
| **Class not found** / **Watchlist problem** | Once, when something in the watchlist needs fixing |

To change the summary time, edit `SUMMARY_HOUR` near the top of `check.js` (24-hour clock).

## Secrets (Settings → Secrets and variables → Actions)

- `BARK_KEY`: your Bark device key (the part after `api.day.app/` in the Bark app).
- `NTFY_TOPIC`: currently unused. ntfy sending is commented out in `check.js`
  (`notify` function); remove the `//` from those 4 lines to switch it back on.

## Testing

Actions tab → **Check class availability** → **Run workflow**. A manual run always
sends the daily summary, so you can see it working straight away.

## Stopping

Actions tab → Check class availability → **⋯ → Disable workflow**.

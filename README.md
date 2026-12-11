# Shotrank

See any Dribbble profile's shots ranked by views.

**Use it here: https://xaevcore.github.io/shotrank/** (no install)

1. On that page, drag the pink **Shotrank** button to your bookmarks bar (show the bar with Ctrl+Shift+B, or ⌘+Shift+B on a Mac).
2. Open any Dribbble profile, for example `dribbble.com/design_monks`.
3. Click the Shotrank bookmark. The ranking opens on top of the page. Press Esc or ✕ to close.

What you get:

- the profile header
- total views, average views per shot, shots ranked and total likes
- the #1 most viewed shot, shown large
- every shot ranked by views, in a Dribbble-style grid (Top 12 / 24 / 48 / All, plus search)
- category filters: **Website**, **Dashboard**, **Mobile app**, **Motion**. Stats, the #1 shot and the ranking all follow the filter.
- a **Monthly** tab: for each month, its total views and its 4 most viewed shots

Categories come from each shot's title and Dribbble tags (Motion = video shots), so a shot can be in more than one, and shots like logos or branding fall only under All.

## How it works

Dribbble's profile grid doesn't show view counts, but each shot's own page does. Shotrank:

1. reads the profile's shot list, 24 shots per page
2. reads each shot's page for its views, likes, saves, comments, post date and tags, newest shots first
3. ranks the shots as results come in

**Speed.** Dribbble only lets a browser open a few shot pages a minute (it answers faster reading with "wait 60 seconds"). Shotrank starts gently, waits when told to and slows itself down, then speeds up again after a run of successes. In testing that settled at about 2–3 shots a minute, so it reads the **newest 48** shots by default (about 20 minutes). Pick **Newest 100** or **All shots** in the scan bar to read more; shots already read are kept. Keep the Dribbble tab open while it reads. You can pause and resume at any time.

**Bot check.** If Dribbble shows its "confirm you are human" page, Shotrank pauses. Click **Verify on Dribbble**, finish the check in the tab that opens, then click **Resume**.

**Cache.** Results are saved in your browser (the bookmark version uses dribbble.com's local storage). The shot list is refreshed after 6 hours and views after 24 hours. Click **Rescan views** to refresh everything now.

## Chrome extension (optional)

The same app also runs as an unpacked Chrome extension: **Code → Download ZIP**, unzip, open `chrome://extensions`, switch on **Developer mode**, **Load unpacked** and pick the folder that contains `manifest.json`. Click the Shotrank toolbar icon on a Dribbble profile.

## Privacy

Everything runs in your browser. Shotrank has no server and collects nothing. It only reads public pages on `dribbble.com`.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The GitHub Pages page with the bookmark button |
| `shotrank.js` | What the bookmark loads: draws Shotrank over the Dribbble page |
| `results.html` / `.css` / `.js` | The ranking page and the scanner (shared by the bookmark and the extension) |
| `lib/dribbble.js` | Parses Dribbble profile, shot list and shot pages; sorts shots into categories |
| `lib/timer-worker.js` | Keeps the scan's timers running at full pace in background tabs |
| `manifest.json`, `background.js` | The Chrome extension |
| `tools/make_icons.py` | Redraws the icons (needs Pillow) |

Open `results.html?demo=1` from a local web server to try the interface with sample data.

Shotrank is not affiliated with Dribbble.

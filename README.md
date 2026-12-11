# Shotrank

A Chrome extension that ranks every shot on a Dribbble profile by views.

Open any profile (for example `dribbble.com/design_monks`) and click the Shotrank icon. A results tab opens with:

- the profile header
- total views, average views per shot, shots ranked and total likes
- the #1 most viewed shot, shown large
- every shot ranked by views, in a Dribbble-style grid (Top 12 / 24 / 48 / All, plus search)
- category filters: **Website**, **Dashboard**, **Mobile app**, **Motion**. Stats, the #1 shot and the ranking all follow the filter.
- a **Monthly** tab: for each month, its total views and its 4 most viewed shots

Categories come from each shot's title and Dribbble tags (Motion = video shots), so a shot can be in more than one, and shots like logos or branding fall only under All.

## Install

1. Download this repo: **Code → Download ZIP**, then unzip it.
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped `shotrank` folder (the one with `manifest.json`).
4. Pin Shotrank from the puzzle-piece menu so the icon stays in the toolbar.

It works in Chrome, Edge, Brave, Arc and other Chromium browsers.

## How it works

Dribbble's profile grid doesn't show view counts, but each shot's own page does. Shotrank:

1. reads the profile's shot list, 24 shots per page
2. opens each shot page in the background and reads its views, likes, saves, comments and post date
3. ranks the shots as results come in

Requests run inside an open Dribbble tab, so they look like normal browsing. If no Dribbble tab is open, Shotrank opens one in the background and closes it when the scan is done.

**Speed.** Dribbble rate-limits fast readers, so Shotrank reads about one shot every 2 seconds. A profile with 500 shots takes around 15–20 minutes the first time. If Dribbble asks it to slow down, it waits and carries on by itself. You can pause and resume at any time.

**Bot check.** If Dribbble shows its "confirm you are human" page, Shotrank pauses. Click **Verify on Dribbble**, finish the check, then click **Resume**.

**Cache.** Results are saved in the browser. The shot list is refreshed after 6 hours and views after 24 hours. Click **Rescan views** to refresh everything now.

## Privacy

Everything runs in your browser. Shotrank has no server and collects nothing. It only reads public pages on `dribbble.com`.

## Files

| File | What it does |
| --- | --- |
| `manifest.json` | Extension manifest (MV3) |
| `background.js` | Toolbar click → opens the results tab for the current profile |
| `results.html` / `.css` / `.js` | The ranking page and the scanner |
| `lib/dribbble.js` | Parses Dribbble profile, shot list and shot pages |
| `tools/make_icons.py` | Redraws the icons (needs Pillow) |

Open `results.html?demo=1` from a local web server to try the interface with sample data.

Shotrank is not affiliated with Dribbble.

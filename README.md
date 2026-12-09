# Έρχεται; · Is it here yet?

Live at <https://www.erxetai-ath.site>.

Nearest Athens bus stop and its next arrivals, styled like a stop's LED arrivals board, with a map and a Greek/English interface. Mobile-first web app (installable PWA) with a zero-dependency Python server. The name is set in `public/i18n.js` (`name`), `public/manifest.webmanifest` and `public/index.html`.

> **Unofficial.** This app is not made by, affiliated with or endorsed by OASA, OSY or STASY. It is a helper for seeing arrivals where stop screens are not working or not installed, or while you are still a little way from the stop. It uses OASA open data, which can be late or wrong.

## Run

```bash
python3 server.py
```

Open http://localhost:8765. Needs Python 3.9+ and nothing else. The compiled timetable `data/gtfs.sqlite` (~12 MB) is committed; when it is missing or older than 7 days the local server re-downloads the OASA GTFS feed (~30 MB) and rebuilds it in the background (~15 s). To rebuild by hand: `python3 tools/build_gtfs.py`.

`HOST` and `PORT` environment variables change the bind address (default `127.0.0.1:8765`). Browsers only share location over HTTPS or on `localhost`, so testing on a phone needs an HTTPS tunnel or deployment.

## Deploy (Vercel)

The repo is laid out for Vercel with no build step: `public/` is served as static files and each endpoint is a Python function (`api/nearby.py`, `api/departures.py`) that reuses `server.py`. The function runs in Frankfurt (`fra1`, closest to the OASA API) and ships with `data/gtfs.sqlite`, so the deployed timetable is whatever is committed. To refresh it, run `python3 tools/build_gtfs.py`, commit and push.

## Data sources and the status indicator

| State | Meaning | Source |
|---|---|---|
| **Live** | Real-time vehicle predictions | OASA telematics API (`telematics.oasa.gr/api`) |
| **Timetable** | Scheduled times, calendar still valid | OASA static GTFS (data.gov.gr) |
| **Historical timetable** | Same timetable after its calendar ended; weekday pattern of the last published feed | OASA static GTFS |
| **Offline** | Device cannot reach the server; shows what it saved last | `localStorage` on the device |

The banner shows the overall state; every departure row carries its own tag, because a live board can still contain timetable rows for lines with no tracked vehicle.

Athens has no public GTFS-Realtime feed for buses, so "live" comes from OASA's telematics API. The GTFS `stop_id` equals the telematics `StopCode`, which is what joins the two.

## Map

Leaflet 1.9.4 is vendored in `public/vendor/` (no CDN), with OpenStreetMap's public tiles. Those tiles are fine for a testbed but not for real traffic: change `TILE_URL` in `public/map.js` to a provider you have an agreement with before launch. If tiles cannot load, the markers still draw on a plain background.

Buses heading to the selected stop are drawn live: each one with a live prediction is looked up with OASA's `getBusLocation` (one call per route, vehicle numbers match `getStopArrivals`), labelled with its line and heading, and dropped when its GPS fix is older than 5 minutes. Tapping a live row on the board shows that bus on the map.

## Languages

Greek and English, in `public/i18n.js`. The first visit follows the browser language, the header button switches, and `/?lang=el` or `/?lang=en` forces one. Stop and destination names come from OASA and stay in Greek.

## Testing the fallbacks

- `/?simulate=live-down` — server skips the live feed, so the timetable takes over
- `/?simulate=offline` — every request fails, so the app shows saved data

## Layout

- `server.py` — local server and all API logic: `POST /api/nearby`, `GET /api/departures?stop=`
- `api/*.py`, `vercel.json` — Vercel functions and config
- `GET /api/health` — whether the timetable loaded and the OASA live API is reachable (useful after a deploy)
- `tools/build_gtfs.py` — GTFS zip → compact SQLite (packed departure minutes per stop / service / route)
- `public/` — the app: `app.js` (logic and rendering), `map.js` (Leaflet wrapper), `i18n.js` (translations), `styles.css`, service worker, manifest

## Data and licences

Timetable and live data come from OASA (Athens Urban Transport Organization): the GTFS feed is published as open data on data.gov.gr, and live predictions come from the OASA telematics API. Map data © OpenStreetMap contributors. Leaflet is BSD-2-Clause.

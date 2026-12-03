#!/usr/bin/env python3
"""Download the OASA (Athens) static GTFS feed and compile it into a compact
SQLite file that the server can query per stop.

The raw feed is ~240 MB of text (4.2M stop_times). The compiled database keeps
only what a departure board needs: for each stop / service day / route+headsign
a packed, sorted array of departure minutes (uint16, minutes after midnight of
the service day, may exceed 1440 for after-midnight trips).

Usage:
    python3 tools/build_gtfs.py              # download + build data/gtfs.sqlite
    python3 tools/build_gtfs.py --zip feed.zip
"""
import argparse
import csv
import io
import json
import os
import re
import sqlite3
import sys
import time
import urllib.request
import zipfile
from array import array
from collections import defaultdict

FEED_URL = (
    "https://data.gov.gr/dataset/fb049bb1-aea6-4443-95fa-8b941dd6a057/"
    "resource/119db488-16ea-4c76-b560-41c472872390/download/osy_gtfs.zip"
)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
DB_PATH = os.path.join(DATA_DIR, "gtfs.sqlite")
USER_AGENT = "Erchetai/0.2 (GTFS departure board)"

SCHEMA = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE stops (
    stop_id TEXT PRIMARY KEY, code TEXT, name TEXT,
    lat REAL, lon REAL, lines TEXT
);
CREATE TABLE routes (
    route_id TEXT PRIMARY KEY, short TEXT, long TEXT,
    type INTEGER, color TEXT, text_color TEXT
);
CREATE TABLE patterns (
    pattern_id INTEGER PRIMARY KEY, route_id TEXT, headsign TEXT
);
CREATE TABLE services (
    service_id TEXT PRIMARY KEY, days TEXT, start_date TEXT, end_date TEXT
);
CREATE TABLE service_exceptions (service_id TEXT, date TEXT, type INTEGER);
CREATE TABLE departures (
    stop_id TEXT, service_id TEXT, pattern_id INTEGER, times BLOB,
    PRIMARY KEY (stop_id, service_id, pattern_id)
) WITHOUT ROWID;
"""


def download(url, dest, log):
    log("Downloading GTFS feed…")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    part = dest + ".part"
    with urllib.request.urlopen(req, timeout=60) as r, open(part, "wb") as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
    os.replace(part, dest)
    log("Downloaded %.1f MB" % (os.path.getsize(dest) / 1e6))


def natural_key(s):
    return [int(p) if p.isdigit() else p for p in re.split(r"(\d+)", s)]


def to_minutes(hms):
    h, m, _ = hms.split(":")
    return int(h) * 60 + int(m)


def build(db_path=DB_PATH, zip_path=None, url=FEED_URL, log=print):
    """Build the SQLite file. Writes to a temp file and swaps it in atomically."""
    os.makedirs(os.path.dirname(db_path), exist_ok=True)
    downloaded = False
    if zip_path is None:
        zip_path = os.path.join(os.path.dirname(db_path), "osy_gtfs.zip")
        download(url, zip_path, log)
        downloaded = True

    t0 = time.time()
    tmp = db_path + ".tmp"
    if os.path.exists(tmp):
        os.remove(tmp)

    with zipfile.ZipFile(zip_path) as z:
        names = set(z.namelist())

        def table(name):
            if name not in names:
                return
            with z.open(name) as raw:
                text = io.TextIOWrapper(raw, encoding="utf-8-sig", newline="")
                for row in csv.DictReader(text):
                    yield row

        db = sqlite3.connect(tmp)
        db.executescript(SCHEMA)

        routes = {}
        for r in table("routes.txt"):
            routes[r["route_id"]] = r
            db.execute(
                "INSERT INTO routes VALUES (?,?,?,?,?,?)",
                (
                    r["route_id"],
                    (r.get("route_short_name") or "").strip(),
                    (r.get("route_long_name") or "").strip(),
                    int(r.get("route_type") or 3),
                    (r.get("route_color") or "").strip(),
                    (r.get("route_text_color") or "").strip(),
                ),
            )

        starts, ends = [], []
        for c in table("calendar.txt"):
            days = "".join(
                c[d]
                for d in (
                    "monday", "tuesday", "wednesday", "thursday",
                    "friday", "saturday", "sunday",
                )
            )
            starts.append(c["start_date"])
            ends.append(c["end_date"])
            db.execute(
                "INSERT INTO services VALUES (?,?,?,?)",
                (c["service_id"], days, c["start_date"], c["end_date"]),
            )
        for c in table("calendar_dates.txt"):
            starts.append(c["date"])
            ends.append(c["date"])
            db.execute(
                "INSERT INTO service_exceptions VALUES (?,?,?)",
                (c["service_id"], c["date"], int(c["exception_type"])),
            )

        log("Reading trips…")
        patterns = {}      # (route_id, headsign) -> pattern_id
        services = {}      # service_id -> small int
        service_names = []
        trip_key = {}      # trip_id -> (pattern_id, service_idx)
        for t in table("trips.txt"):
            pk = (t["route_id"], (t.get("trip_headsign") or "").strip())
            pid = patterns.get(pk)
            if pid is None:
                pid = patterns[pk] = len(patterns) + 1
            sidx = services.get(t["service_id"])
            if sidx is None:
                sidx = services[t["service_id"]] = len(service_names)
                service_names.append(t["service_id"])
            trip_key[t["trip_id"]] = (pid, sidx)

        log("Reading stop_times (this is the big one)…")
        deps = defaultdict(lambda: array("H"))  # (stop_id, pid, sidx) -> minutes
        last = {}  # trip_id -> (seq, key, minute, counted) for the final stop
        n = 0
        with z.open("stop_times.txt") as raw:
            text = io.TextIOWrapper(raw, encoding="utf-8-sig", newline="")
            reader = csv.reader(text)
            head = next(reader)
            i_trip = head.index("trip_id")
            i_dep = head.index("departure_time")
            i_stop = head.index("stop_id")
            i_seq = head.index("stop_sequence")
            i_pick = head.index("pickup_type") if "pickup_type" in head else -1
            for row in reader:
                n += 1
                tk = trip_key.get(row[i_trip])
                if tk is None or not row[i_dep]:
                    continue
                minute = to_minutes(row[i_dep])
                if minute > 65535:
                    continue
                key = (row[i_stop], tk[0], tk[1])
                boardable = i_pick < 0 or row[i_pick] in ("", "0")
                if boardable:
                    deps[key].append(minute)
                seq = int(row[i_seq])
                prev = last.get(row[i_trip])
                if prev is None or seq > prev[0]:
                    last[row[i_trip]] = (seq, key, minute, boardable)

        # A trip's final stop is an arrival, not a departure: drop it.
        drop = defaultdict(list)
        for _seq, key, minute, counted in last.values():
            if counted:
                drop[key].append(minute)
        for key, minutes in drop.items():
            arr = deps[key]
            for m in minutes:
                try:
                    arr.remove(m)
                except ValueError:
                    pass

        log("Writing database…")
        stop_lines = defaultdict(set)
        pattern_route = {pid: pk[0] for pk, pid in patterns.items()}
        rows = []
        n_dep = 0
        for (stop_id, pid, sidx), arr in deps.items():
            if not arr:
                continue
            arr = array("H", sorted(arr))
            if sys.byteorder == "big":
                arr.byteswap()
            n_dep += len(arr)
            rows.append((stop_id, service_names[sidx], pid, arr.tobytes()))
            r = routes.get(pattern_route[pid])
            if r:
                stop_lines[stop_id].add((r.get("route_short_name") or "").strip())
        db.executemany("INSERT INTO departures VALUES (?,?,?,?)", rows)
        db.executemany(
            "INSERT INTO patterns VALUES (?,?,?)",
            [(pid, pk[0], pk[1]) for pk, pid in patterns.items()],
        )

        n_stops = 0
        for s in table("stops.txt"):
            lines = sorted(stop_lines.get(s["stop_id"], ()), key=natural_key)
            try:
                lat, lon = float(s["stop_lat"]), float(s["stop_lon"])
            except (TypeError, ValueError):
                continue
            n_stops += 1
            db.execute(
                "INSERT INTO stops VALUES (?,?,?,?,?,?)",
                (
                    s["stop_id"],
                    (s.get("stop_code") or "").strip(),
                    " ".join((s.get("stop_name") or "").split()),
                    lat, lon,
                    json.dumps(lines, ensure_ascii=False),
                ),
            )

        meta = {
            "source_url": url,
            "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "feed_start": min(starts) if starts else "",
            "feed_end": max(ends) if ends else "",
            "stops": str(n_stops),
            "departures": str(n_dep),
        }
        db.executemany("INSERT INTO meta VALUES (?,?)", list(meta.items()))
        db.commit()
        db.execute("VACUUM")
        db.close()

    os.replace(tmp, db_path)
    if downloaded:
        os.remove(zip_path)
    log(
        "Built %s: %d stops, %d departures from %d stop_times rows, %.1f MB in %.0fs"
        % (
            os.path.relpath(db_path, ROOT), n_stops, n_dep, n,
            os.path.getsize(db_path) / 1e6, time.time() - t0,
        )
    )
    return meta


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--zip", help="use a local GTFS zip instead of downloading")
    ap.add_argument("--url", default=FEED_URL, help="GTFS feed URL")
    ap.add_argument("--out", default=DB_PATH, help="output SQLite path")
    args = ap.parse_args()
    build(db_path=args.out, zip_path=args.zip, url=args.url)

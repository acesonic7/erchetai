#!/usr/bin/env python3
"""Erchetai (Έρχεται) — nearest bus stop and next departures for Athens.

Zero-dependency server (Python 3.9+ standard library only):

  * serves the web app from ./public
  * POST /api/nearby      {lat, lon}  -> closest stops
  * GET  /api/departures?stop=<id>    -> next departures with a data-source tag

Departures come from, in order of preference:
  1. "live"        OASA telematics real-time predictions
  2. "scheduled"   static GTFS timetable, while its calendar is still valid
  3. "historical"  the same timetable after its calendar has expired
The client adds a fourth state, "offline", when it cannot reach this server
and falls back to what it saved last.
"""
import json
import math
import os
import re
import sqlite3
import sys
import threading
import time
import traceback
import urllib.parse
import urllib.request
from array import array
from bisect import bisect_left
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(ROOT, "public")
DB_PATH = os.path.join(ROOT, "data", "gtfs.sqlite")
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8765"))
TZ = ZoneInfo("Europe/Athens")

LIVE_URL = os.environ.get("LIVE_API_URL", "https://telematics.oasa.gr/api/")
LIVE_TIMEOUT = 4.0          # seconds before we give up on live and use the timetable
LIVE_CACHE_S = 10           # share one upstream call between clients for this long
ROUTES_CACHE_S = 24 * 3600
GTFS_MAX_AGE_S = 7 * 24 * 3600
MAX_ROUTE_LOOKUPS = 10      # bus-position calls per stop refresh (one per route)
POSITION_MAX_AGE_S = 300    # older GPS fixes are not drawn
APP_NAME = "Erchetai"
USER_AGENT = APP_NAME + "/0.2 (departure board)"
NEARBY_STOPS = 12          # enough to fill the map; the list shows the closest few

pool = ThreadPoolExecutor(max_workers=8)


def log(msg):
    sys.stderr.write("[%s] %s\n" % (APP_NAME.lower(), msg))
    sys.stderr.flush()


def destination(headsign):
    """'ΚΗΦΙΣΙΑ - ΣΤΟΥΡΝΑΡΗ' -> 'ΣΤΟΥΡΝΑΡΗ' (OASA headsigns are origin - destination)."""
    return headsign.rsplit(" - ", 1)[-1].strip() if headsign else ""


def norm(text):
    return re.sub(r"[\W_]+", "", text or "").upper()


def same_place(a, b):
    """Loose match between names from the two sources ('ΣΥΝΤΑΓΜΑ EXPRESS' ~ 'ΣΥΝΤΑΓΜΑ')."""
    a, b = norm(a), norm(b)
    return bool(a and b) and (a in b or b in a)


def mode_of(route):
    """GTFS route_type 11 is trolleybus; everything else in this feed is bus."""
    return "trolley" if route and route.get("type") == 11 else "bus"


def parse_ymd(s):
    return date(int(s[:4]), int(s[4:6]), int(s[6:8]))


# ---------------------------------------------------------------- timetable

class Gtfs:
    """Read-only view over the compiled GTFS SQLite file."""

    def __init__(self, path):
        self.db = sqlite3.connect(
            "file:%s?mode=ro&immutable=1" % urllib.parse.quote(path), uri=True, check_same_thread=False
        )
        self.lock = threading.Lock()
        cur = self.db.cursor()
        self.meta = dict(cur.execute("SELECT key, value FROM meta"))
        self.routes = {
            r[0]: {"short": r[1], "long": r[2], "color": r[3], "text_color": r[4], "type": r[5]}
            for r in cur.execute("SELECT route_id, short, long, color, text_color, type FROM routes")
        }
        self.patterns = {
            r[0]: (r[1], r[2]) for r in cur.execute("SELECT pattern_id, route_id, headsign FROM patterns")
        }
        self.services = [
            (r[0], r[1], parse_ymd(r[2]), parse_ymd(r[3]))
            for r in cur.execute("SELECT service_id, days, start_date, end_date FROM services")
        ]
        self.exceptions = {}
        for sid, d, typ in cur.execute("SELECT service_id, date, type FROM service_exceptions"):
            self.exceptions.setdefault(parse_ymd(d), []).append((sid, typ))
        self.feed_start = parse_ymd(self.meta["feed_start"])
        self.feed_end = parse_ymd(self.meta["feed_end"])
        # Only stops that actually have departures are useful as "nearest stop".
        self.stops = []
        self.stop_by_id = {}
        for sid, code, name, lat, lon, lines in cur.execute(
            "SELECT stop_id, code, name, lat, lon, lines FROM stops"
        ):
            lines = json.loads(lines)
            stop = {"id": sid, "code": code, "name": name, "lat": lat, "lon": lon, "lines": lines}
            self.stop_by_id[sid] = stop
            if lines:
                self.stops.append(stop)

    def resolve(self, line_code, short):
        """Live line code -> (GTFS route_id, route).

        The live API can use codes the published timetable does not have yet
        (new or renumbered lines); then match on the line number when that
        is unambiguous.
        """
        route = self.routes.get(line_code) if line_code else None
        if route:
            return line_code, route
        if not hasattr(self, "_by_short"):
            self._by_short = {}
            for rid, rt in self.routes.items():
                self._by_short.setdefault(rt["short"], []).append(rid)
        ids = self._by_short.get(short) or []
        if len(ids) == 1:
            return ids[0], self.routes[ids[0]]
        if ids and len({self.routes[i]["type"] for i in ids}) == 1:
            return line_code, self.routes[ids[0]]   # same mode, ambiguous route: mode only
        return line_code, None

    def feed_info(self, today):
        return {
            "valid_from": self.feed_start.isoformat(),
            "valid_to": self.feed_end.isoformat(),
            "expired": today > self.feed_end,
            "not_yet_valid": today < self.feed_start,
            "built_at": self.meta.get("built_at"),
        }

    def nearest(self, lat, lon, n):
        k = math.cos(math.radians(lat))
        scored = sorted(
            self.stops,
            key=lambda s: (s["lat"] - lat) ** 2 + ((s["lon"] - lon) * k) ** 2,
        )[:n]
        return [dict(s, distance_m=round(haversine_m(lat, lon, s["lat"], s["lon"]))) for s in scored]

    def services_on(self, day):
        """Service ids running on `day`, and whether the calendar really covers it.

        Outside the feed's validity window we fall back to the weekday pattern
        of the last published timetable and flag the result as not exact.
        """
        wd = day.weekday()
        if self.feed_start <= day <= self.feed_end:
            active = {sid for sid, days, s, e in self.services if days[wd] == "1" and s <= day <= e}
            for sid, typ in self.exceptions.get(day, ()):
                if typ == 1:
                    active.add(sid)
                else:
                    active.discard(sid)
            return active, True
        return {sid for sid, days, _s, _e in self.services if days[wd] == "1"}, False

    def departures(self, stop_id, now, horizon_min, limit):
        """Upcoming timetable departures as (seconds_from_now, pattern_id, exact)."""
        now_sec = now.hour * 3600 + now.minute * 60 + now.second
        out = []
        # Yesterday's service day can still be running after midnight (25:10:00).
        for offset in (-1, 0, 1):
            sids, exact = self.services_on(now.date() + timedelta(days=offset))
            if not sids:
                continue
            lo = now_sec // 60 - offset * 1440
            hi = lo + horizon_min
            if hi < 0:
                continue
            sids = sorted(sids)
            sql = (
                "SELECT pattern_id, times FROM departures WHERE stop_id=? AND service_id IN (%s)"
                % ",".join("?" * len(sids))
            )
            with self.lock:
                rows = self.db.execute(sql, [stop_id] + sids).fetchall()
            for pid, blob in rows:
                times = array("H")
                times.frombytes(blob)
                if sys.byteorder == "big":
                    times.byteswap()
                i = bisect_left(times, max(lo, 0))
                while i < len(times) and times[i] <= hi:
                    out.append(((times[i] + offset * 1440) * 60 - now_sec, pid, exact))
                    i += 1
        out.sort()
        return out[:limit]


def haversine_m(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (
        math.sin((p2 - p1) / 2) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    )
    return 6371000 * 2 * math.asin(math.sqrt(a))


# --------------------------------------------------------------------- live

def live_call(act, **params):
    query = urllib.parse.urlencode(dict(act=act, **params))
    req = urllib.request.Request(
        LIVE_URL + "?" + query,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=LIVE_TIMEOUT) as r:
        body = r.read().strip()
    return json.loads(body.decode("utf-8")) if body else None


class Live:
    """OASA telematics client with short-lived caching."""

    def __init__(self):
        self.lock = threading.Lock()
        self.arrivals_cache = {}   # stop_id -> (fetched_at, result)
        self.routes_cache = {}     # stop_id -> (fetched_at, {route_code: info})

    def _routes(self, stop_id):
        hit = self.routes_cache.get(stop_id)
        if hit and time.time() - hit[0] < ROUTES_CACHE_S:
            return hit[1]
        return None

    def _fetch_routes(self, stop_id):
        raw = live_call("webRoutesForStop", p1=stop_id) or []
        routes = {
            str(r.get("RouteCode")): {
                "line": (r.get("LineID") or "").strip(),
                "line_code": str(r.get("LineCode")),
                "headsign": " ".join((r.get("RouteDescr") or "").split()),
            }
            for r in raw
        }
        self.routes_cache[stop_id] = (time.time(), routes)
        return routes

    def arrivals(self, stop_id):
        """-> {ok, error, fetched_at, rows:[{line, line_code, headsign, minutes, vehicle}]}"""
        with self.lock:
            hit = self.arrivals_cache.get(stop_id)
            if hit and time.time() - hit[0] < (LIVE_CACHE_S if hit[1]["ok"] else 3):
                return hit[1]
        t0 = time.time()
        try:
            routes = self._routes(stop_id)
            f_arr = pool.submit(live_call, "getStopArrivals", p1=stop_id)
            f_routes = None if routes is not None else pool.submit(self._fetch_routes, stop_id)
            raw = f_arr.result() or []
            if f_routes is not None:
                try:
                    routes = f_routes.result()
                except Exception:
                    routes = {}
            rows = []
            for a in raw:
                try:
                    minutes = int(a.get("btime2"))
                except (TypeError, ValueError):
                    continue
                info = routes.get(str(a.get("route_code")), {})
                rows.append({
                    "line": info.get("line") or "•",
                    "line_code": info.get("line_code"),
                    "route_code": str(a.get("route_code") or ""),
                    "headsign": info.get("headsign", ""),
                    "minutes": minutes,
                    "vehicle": str(a.get("veh_code") or ""),
                    "pos": None,
                })
            self._attach_positions(rows)
            result = {"ok": True, "error": None, "rows": rows}
        except Exception as e:  # timeouts, DNS, TLS, bad JSON — all mean "no live data"
            reason = "timeout" if "timed out" in str(e).lower() else type(e).__name__
            result = {"ok": False, "error": reason, "rows": []}
        result["fetched_at"] = time.time()
        result["latency_ms"] = round((time.time() - t0) * 1000)
        with self.lock:
            self.arrivals_cache[stop_id] = (time.time(), result)
            if len(self.arrivals_cache) > 2000:
                self.arrivals_cache.clear()
        return result

    def _attach_positions(self, rows):
        """Add the GPS position of each predicted vehicle, one call per route.

        Positions are a bonus: any failure just leaves pos as None.
        """
        codes = []
        for r in rows:
            if r["route_code"] and r["route_code"] not in codes:
                codes.append(r["route_code"])
        codes = codes[:MAX_ROUTE_LOOKUPS]
        if not codes:
            return
        futures = {c: pool.submit(live_call, "getBusLocation", p1=c) for c in codes}
        fixes = {}
        now = datetime.now(TZ)
        for code, f in futures.items():
            try:
                for v in f.result() or []:
                    try:
                        at = datetime.strptime(v["CS_DATE"][:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=TZ)
                        age = (now - at).total_seconds()
                        if age > POSITION_MAX_AGE_S:
                            continue
                        fixes[(code, str(v["VEH_NO"]))] = {
                            "lat": float(v["CS_LAT"]), "lon": float(v["CS_LNG"]),
                            "heading": v.get("VEH_HEADING"),
                            "age_s": max(0, round(age)),
                        }
                    except (KeyError, TypeError, ValueError):
                        continue
            except Exception:
                continue
        for r in rows:
            r["pos"] = fixes.get((r["route_code"], r["vehicle"]))

    def closest_stops(self, lat, lon, n):
        """Used only while the timetable database is not available yet."""
        raw = live_call("getClosestStops", p1=lat, p2=lon) or []
        stops = []
        for s in raw:
            try:
                slat, slon = float(s["StopLat"]), float(s["StopLng"])
            except (KeyError, TypeError, ValueError):
                continue
            stops.append({
                "id": str(s.get("StopCode")),
                "code": str(s.get("StopID") or ""),
                "name": " ".join((s.get("StopDescr") or "").split()),
                "lat": slat, "lon": slon, "lines": [],
                "distance_m": round(haversine_m(lat, lon, slat, slon)),
            })
        stops.sort(key=lambda s: s["distance_m"])
        return stops[:n]


# ---------------------------------------------------------------------- app

class App:
    def __init__(self, background=True):
        """background=False for serverless hosts, where the timetable ships with the deployment."""
        self.gtfs = None
        self.live = Live()
        self.load_gtfs()
        if background:
            threading.Thread(target=self.maintain_gtfs, daemon=True).start()

    def load_gtfs(self):
        if not os.path.exists(DB_PATH):
            self.gtfs_error = "missing: %s" % DB_PATH
            return
        try:
            self.gtfs = Gtfs(DB_PATH)
            self.gtfs_error = None
            log("Timetable loaded: %d stops, valid %s → %s" % (
                len(self.gtfs.stops), self.gtfs.feed_start, self.gtfs.feed_end))
        except Exception as e:
            self.gtfs_error = repr(e)
            log("Could not load timetable: %r" % e)

    def health(self):
        """What a deployment can and cannot reach. Contains no user data."""
        t0 = time.time()
        try:
            live_call("getStopArrivals", p1="10361")
            live = {"ok": True}
        except Exception as e:
            live = {"ok": False, "error": repr(e)[:300]}
        live["ms"] = round((time.time() - t0) * 1000)
        return {
            "python": sys.version.split()[0],
            "timetable": {
                "loaded": self.gtfs is not None,
                "error": getattr(self, "gtfs_error", None),
                "stops": len(self.gtfs.stops) if self.gtfs else 0,
                "file_bytes": os.path.getsize(DB_PATH) if os.path.exists(DB_PATH) else None,
            },
            "live_api": live,
        }

    def maintain_gtfs(self):
        """Build the timetable on first run and refresh it when it gets old."""
        stale = (
            not os.path.exists(DB_PATH)
            or time.time() - os.path.getmtime(DB_PATH) > GTFS_MAX_AGE_S
        )
        if not stale:
            return
        try:
            log("Timetable missing or older than 7 days — fetching the GTFS feed in the background")
            sys.path.insert(0, os.path.join(ROOT, "tools"))
            import build_gtfs
            build_gtfs.build(db_path=DB_PATH, log=log)
            self.load_gtfs()
        except Exception as e:
            log("GTFS refresh failed (%r); keeping what we have" % e)

    def nearby(self, lat, lon, n=NEARBY_STOPS):
        gtfs = self.gtfs
        if gtfs:
            return {"source": "gtfs", "stops": gtfs.nearest(lat, lon, n)}
        return {"source": "live-api", "stops": self.live.closest_stops(lat, lon, n)}

    def departures(self, stop_id, simulate=None):
        gtfs = self.gtfs
        now = datetime.now(TZ)
        now_ms = int(time.time() * 1000)

        if simulate == "live-down":
            live = {"ok": False, "error": "simulated", "rows": [], "fetched_at": time.time(), "latency_ms": 0}
        else:
            live = self.live.arrivals(stop_id)

        stop = gtfs.stop_by_id.get(stop_id) if gtfs else None
        deps = []
        vehicles = []   # buses heading to this stop that report a GPS position
        live_seen = []  # (line_code, destination) pairs that have a tracked vehicle
        for r in live["rows"]:
            route_id, route = gtfs.resolve(r["line_code"], r["line"]) if gtfs else (r["line_code"], None)
            dest = destination(r["headsign"])
            live_seen.append((route_id, dest))
            if r.get("pos") and r["vehicle"] not in {v["id"] for v in vehicles}:
                vehicles.append(dict(r["pos"], id=r["vehicle"], line=r["line"], dest=dest,
                                     minutes=r["minutes"], mode=mode_of(route)))
            deps.append({
                "line": r["line"],
                "dest": dest,
                "headsign": r["headsign"],
                "at": int((live["fetched_at"] + r["minutes"] * 60) * 1000),
                "kind": "live",
                "mode": mode_of(route),
                "vehicle": r["vehicle"] if r.get("pos") else None,
                # A bus whose destination is this stop is arriving, not departing.
                "terminates": bool(stop) and same_place(dest, stop["name"]),
                "color": (route or {}).get("color") or "",
                "text_color": (route or {}).get("text_color") or "",
            })

        sched_kind = None
        if gtfs:
            # With live data on screen, the timetable only fills in lines that
            # have no tracked vehicle, and only for the near future.
            if deps:
                rows = gtfs.departures(stop_id, now, 90, 200)
            else:
                rows = gtfs.departures(stop_id, now, 6 * 60, 40) or gtfs.departures(stop_id, now, 30 * 60, 12)
            for delta_s, pid, exact in rows:
                route_id, headsign = gtfs.patterns[pid]
                dest = destination(headsign)
                if any(code == route_id and same_place(dest, d) for code, d in live_seen):
                    continue
                route = gtfs.routes.get(route_id, {})
                kind = "scheduled" if exact else "historical"
                sched_kind = sched_kind or kind
                deps.append({
                    "line": route.get("short") or "•",
                    "dest": dest,
                    "headsign": headsign,
                    "at": now_ms + delta_s * 1000,
                    "kind": kind,
                    "mode": mode_of(route),
                    "terminates": False,
                    "color": route.get("color") or "",
                    "text_color": route.get("text_color") or "",
                })

        deps.sort(key=lambda d: d["at"])
        deps = deps[:40]

        if live["rows"]:
            status = "live"
        elif sched_kind:
            status = sched_kind
        elif live["ok"]:
            status = "live"          # feed is up, there is simply nothing coming
        else:
            status = "unavailable"

        return {
            "stop": stop,
            "status": status,
            "live": {
                "ok": live["ok"], "error": live["error"],
                "count": len(live["rows"]), "latency_ms": live["latency_ms"],
                "source": "OASA telematics",
            },
            "feed": gtfs.feed_info(now.date()) if gtfs else None,
            "generated_at": now_ms,
            "departures": deps,
            "vehicles": vehicles,
        }


STOP_RE = re.compile(r"^[0-9A-Za-z_-]{1,20}$")


def endpoint(path):
    """'/api/nearby', '/api/nearby/' or '/api/nearby.py' -> 'nearby'; None outside /api/.

    Hosts differ in the path they hand a function, so match on the last segment.
    """
    if not path.startswith("/api/"):
        return None
    name = path.rstrip("/").rsplit("/", 1)[-1]
    return name[:-3] if name.endswith(".py") else name


class Handler(SimpleHTTPRequestHandler):
    server_version = APP_NAME
    _app = None   # set by __main__ below; created on first use elsewhere (Vercel)
    _app_lock = threading.Lock()

    @property
    def app(self):
        # Stored on the base class, so it works whichever subclass a host instantiates.
        if Handler._app is None:
            with Handler._app_lock:
                if Handler._app is None:
                    Handler._app = App(background=False)
        return Handler._app
    extensions_map = dict(SimpleHTTPRequestHandler.extensions_map, **{
        ".webmanifest": "application/manifest+json",
        ".js": "text/javascript",
        ".svg": "image/svg+xml",
    })

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_DIR, **kwargs)

    def log_message(self, fmt, *args):
        pass  # keep locations and stop lookups out of the logs

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if endpoint(url.path) == "departures":
            q = urllib.parse.parse_qs(url.query)
            stop_id = (q.get("stop") or [""])[0]
            if not STOP_RE.match(stop_id):
                return self.send_json({"error": "bad stop id"}, 400)
            try:
                return self.send_json(self.app.departures(stop_id, (q.get("simulate") or [None])[0]))
            except Exception:
                log("departures failed:\n" + traceback.format_exc())
                return self.send_json({"error": "internal error"}, 500)
        if endpoint(url.path) == "health":
            try:
                return self.send_json(self.app.health())
            except Exception:
                return self.send_json({"error": traceback.format_exc()[-1500:]}, 500)
        if endpoint(url.path) is not None:
            return self.send_json({"error": "not found"}, 404)
        return super().do_GET()

    def do_POST(self):
        url = urllib.parse.urlsplit(self.path)
        if endpoint(url.path) != "nearby":
            return self.send_json({"error": "not found"}, 404)
        try:
            length = min(int(self.headers.get("Content-Length") or 0), 4096)
            body = json.loads(self.rfile.read(length) or b"{}")
            lat, lon = float(body["lat"]), float(body["lon"])
            if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                raise ValueError
        except Exception:
            return self.send_json({"error": "lat and lon are required"}, 400)
        try:
            return self.send_json(self.app.nearby(lat, lon))
        except Exception as e:
            log("nearby failed: %r" % e)
            return self.send_json({"error": "stops unavailable"}, 503)


if __name__ == "__main__":
    Handler._app = App()
    httpd = ThreadingHTTPServer((HOST, PORT), Handler)
    httpd.daemon_threads = True
    log("%s running at http://%s:%d" % (APP_NAME, "localhost" if HOST == "127.0.0.1" else HOST, PORT))
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass

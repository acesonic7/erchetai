"""Vercel function for /api/departures. All logic lives in server.py at the repo root;
static files are served by Vercel from ./public."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server  # noqa: E402

server.APP = server.App(background=False)


class handler(server.Handler):
    pass

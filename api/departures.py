"""Vercel function for /api/departures. All logic lives in server.py at the repo root;
static files are served by Vercel from ./public."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from server import App, Handler  # noqa: E402


class handler(Handler):
    app = App(background=False)

"""Vercel entry point: every /api/* request is rewritten to this function.

Static files are served by Vercel from ./public; the timetable database is
bundled with the function (see vercel.json), so nothing is built at runtime.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server  # noqa: E402

server.APP = server.App(background=False)


class handler(server.Handler):
    pass

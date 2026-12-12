#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
test -x .venv/bin/python || python3.12 -m venv .venv
exec .venv/bin/python scripts/start.py

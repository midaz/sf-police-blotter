#!/usr/bin/env python3
"""
Fetch and print the most recently updated 911 call from:
  https://data.sfgov.org/api/v3/views/gnap-fj3t/query.json

This view is much closer to "realtime" than monthly rollups. We order by
`call_last_updated_at` (DESC) and take 1 row.

Auth:
  - Reads token from env var `socrata_app_token` or `SOCRATA_APP_TOKEN`
  - If not present, tries to parse a local .env file in the current directory
"""

from __future__ import annotations

import json
import os
import sys
import urllib.parse
import urllib.request
from typing import Any, Dict, Optional, Tuple


ENDPOINT = "https://data.sfgov.org/api/v3/views/gnap-fj3t/query.json"
DEFAULT_SOQL = "select * order by call_last_updated_at desc limit 100"


def _load_dotenv(path: str = ".env") -> Dict[str, str]:
    """Very small .env loader (KEY=VALUE, optional quotes)."""
    env: Dict[str, str] = {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            for raw in f:
                line = raw.strip()
                if not line or line.startswith("#"):
                    continue
                if line.startswith("export "):
                    line = line[len("export ") :].lstrip()
                if "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip()
                if len(v) >= 2 and ((v[0] == v[-1] == '"') or (v[0] == v[-1] == "'")):
                    v = v[1:-1]
                env[k] = v
    except FileNotFoundError:
        return {}
    return env


def _get_token() -> str:
    token = os.getenv("socrata_app_token") or os.getenv("SOCRATA_APP_TOKEN")
    if token:
        return token
    dotenv = _load_dotenv(".env")
    token = dotenv.get("socrata_app_token") or dotenv.get("SOCRATA_APP_TOKEN")
    if token:
        return token
    raise SystemExit(
        "Missing Socrata app token. Set env var `socrata_app_token` (or `SOCRATA_APP_TOKEN`) "
        "or add it to .env."
    )


def _pick_first_item(payload: Any) -> Tuple[Optional[Any], str]:
    """Try common Socrata shapes; return (first_item, debug_path)."""
    if isinstance(payload, list):
        return (payload[0] if payload else None, "[0]")

    if isinstance(payload, dict):
        for key in ("results", "data", "rows", "items"):
            v = payload.get(key)
            if isinstance(v, list):
                return (v[0] if v else None, f".{key}[0]")
        for k, v in payload.items():
            if isinstance(v, list):
                return (v[0] if v else None, f".{k}[0]")

    return (None, "<unknown>")


def main() -> int:
    token = _get_token()

    params = {
        "query": DEFAULT_SOQL,
        "$$app_token": token,
    }
    url = ENDPOINT + "?" + urllib.parse.urlencode(params)

    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "X-App-Token": token,
            "User-Agent": "salim-hack-night/get_latest_911_call.py",
        },
        method="GET",
    )

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
    except Exception as e:
        print(f"Request failed: {e}", file=sys.stderr)
        return 2

    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        print("Response was not valid JSON. First 500 chars:", file=sys.stderr)
        print(raw[:500], file=sys.stderr)
        return 3

    if isinstance(payload, dict) and payload.get("error") is True:
        print(json.dumps(payload, indent=2, sort_keys=True))
        return 4

    first_item, path = _pick_first_item(payload)
    if first_item is None:
        print("No items found in response (or unknown response shape). Full payload:", file=sys.stderr)
        print(json.dumps(payload, indent=2, sort_keys=True))
        return 5

    print(json.dumps(first_item, indent=2, sort_keys=True))
    print(f"\n(picked first item from payload at {path})", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())



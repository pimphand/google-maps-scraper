#!/usr/bin/env python3
"""Run the PostgreSQL-backed scraper and enrichment for configured categories."""

import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent


def main(country_override=None):
    if sys.argv[1:] in (["--help"], ["-h"]):
        print(f"Usage: {Path(sys.argv[0]).name} [category ...]")
        return 0
    search = json.loads((ROOT / "config/scraper.json").read_text())["search"]
    country = country_override or search["country"]
    categories = sys.argv[1:] or [entry["slug"] for entry in search["categories"] if entry["enabled"]]
    for category in categories:
        for action in ("scrape", "enrich"):
            args = ["npm", "run", "cli", "--", action, "--country", country, "--category", category]
            if action == "scrape":
                args += ["--states", "all"]
            result = subprocess.run(args, cwd=ROOT, check=False)
            if result.returncode:
                return result.returncode
    return 0


if __name__ == "__main__":
    sys.exit(main())

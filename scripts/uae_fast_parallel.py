#!/usr/bin/env python3
"""Compatibility entry point for the PostgreSQL-backed UAE pipeline."""

import sys

from run_category_pipeline import main


if __name__ == "__main__":
    sys.exit(main("ae"))

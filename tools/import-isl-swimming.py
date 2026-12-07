#!/usr/bin/env python3
"""Prepare a local Lab input from the pinned ISL 2019 and 2020 timing books."""

import argparse
import json
import os
import re
import subprocess
import unicodedata
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path


EPOCH = date(2000, 1, 3)
EVENT = re.compile(r"\b(Women|Men)'s 50m Freestyle(?:[ \t]+Final)?[ \t]*$", re.MULTILINE)
DATE = re.compile(r"^[ \t]*(\d{1,2} [A-Z]{3} 20\d{2})[ \t]+-[ \t]+(\d{1,2}:\d{2})", re.MULTILINE)
FINISH = re.compile(
    r"^[ \t]*=?([1-8])[ \t]+([1-8])[ \t]+(.+?)[ \t]{2,}[A-Z]{3}"
    r"[ \t]+\d\.\d{2}[ \t]+(\d{2}\.\d{2})\b",
    re.MULTILINE,
)
UNCLASSIFIED = re.compile(
    r"^[ \t]+([1-8])[ \t]+.+?[ \t]{2,}[A-Z]{3}[ \t]+(?:DNS|DSQ)\b",
    re.MULTILINE,
)


def swimmer_name(raw_name):
    name = unicodedata.normalize("NFKD", raw_name.casefold())
    name = "".join(char for char in name if not unicodedata.combining(char))
    return " ".join(name.split())


def read_book(path, aliases):
    text = subprocess.run(
        ["pdftotext", "-layout", "-enc", "UTF-8", path, "-"],
        check=True, capture_output=True, encoding="utf-8",
    ).stdout
    races = []
    for page in text.split("\f"):
        title = EVENT.search(page)
        if title is None:
            continue
        timing_date = DATE.search(page)
        if timing_date is None:
            raise ValueError(f"Missing race date in {path.name}")
        start = datetime.strptime(f"{timing_date[1]} {timing_date[2]}", "%d %b %Y %H:%M")
        finish = FINISH.findall(page)
        lanes = sorted(int(row[1]) for row in finish) + [int(lane) for lane in UNCLASSIFIED.findall(page)]
        places = [int(row[0]) for row in finish]
        times = [float(row[3]) for row in finish]
        if sorted(lanes) != list(range(1, 9)) or len(finish) < 7 or times != sorted(times):
            raise ValueError(f"Incomplete or misordered finish in {path.name}")
        if places != [times.index(time) + 1 for time in times]:
            raise ValueError(f"Places do not match official times in {path.name}")
        names = [swimmer_name(row[2]) for row in finish]
        names = [aliases.get(name, name) for name in names]
        if len(set(names)) != len(names):
            raise ValueError(f"Duplicate swimmer in {path.name}")
        races.append((start, title[1].lower(), list(zip(names, places))))
    if len(races) != 2 or {race[1] for race in races} != {"women", "men"}:
        raise ValueError(f"Expected the two individual 50 m freestyle fields in {path.name}")
    return races


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="ISL directory in the pinned Pilgrim_Data mirror")
    parser.add_argument("--aliases", type=Path, help="Local JSON object mapping published name variants to one spelling")
    parser.add_argument("--output", required=True, type=Path, help="Local path for the Lab JSON input")
    args = parser.parse_args()

    season_one = sorted((args.source / "Season_1_2019").glob("*_Day_1*.pdf"))
    season_two = sorted((args.source / "Season_2_2020").glob("*.pdf"))
    if len(season_one) != 7 or len(season_two) != 13:
        raise ValueError("Expected seven 2019 Day 1 books and all thirteen 2020 books")
    aliases = {}
    if args.aliases:
        source_aliases = json.loads(args.aliases.read_text(encoding="utf-8"))
        aliases = {swimmer_name(name): swimmer_name(canonical) for name, canonical in source_aliases.items()}
    races = sorted(race for path in season_one + season_two for race in read_book(path, aliases))
    events = defaultdict(list)
    swimmer_ids = {}
    for index, (start, group, results) in enumerate(races, start=1):
        finish = []
        for name, place in results:
            racer = swimmer_ids.setdefault((group, name), f"swimmer-{len(swimmer_ids) + 1}")
            finish.append({"racer_id": racer, "place": place})
        events[(start.date() - EPOCH).days].append({
            "field_id": f"isl-free50-{index}", "pool_id": f"{group}-free50", "finish": finish,
        })
    payload = {
        "schema_version": 1,
        "events": [{"day": day, "fields": fields} for day, fields in events.items()],
    }
    with open(args.output, "w", encoding="utf-8", opener=lambda path, flags: os.open(path, flags, 0o600)) as output:
        json.dump(payload, output, separators=(",", ":"))
        output.write("\n")
    print(f"Imported {len(races)} fields across {len(events)} race days and {len(swimmer_ids)} swimmers.")


if __name__ == "__main__":
    main()

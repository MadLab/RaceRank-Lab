"""Extract an elite classical subset from pinned Lichess Broadcast archives."""

import argparse
from orr_import import write_collection
from collections import Counter
from datetime import date
import hashlib
from pathlib import Path
import re
import subprocess


ARCHIVE = "https://database.lichess.org/broadcast/"
LICENSE = "https://creativecommons.org/licenses/by-sa/4.0/"
MONTHS = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]
FIRST_DAY = "2026-07-01"
LAST_DAY = "2026-11-30"
MINIMUM_ELO = 2300
TAG = re.compile(r'^\[(\w+) "((?:[^"\\]|\\.)*)"\]\s*$')
OUTCOMES = {"1-0": "white", "1/2-1/2": "draw", "0-1": "black"}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def pgn_games(path):
    with subprocess.Popen(
        ["zstd", "-dc", str(path)], stdout=subprocess.PIPE, text=True, encoding="utf-8"
    ) as process:
        tags = {}
        has_moves = False
        for line in process.stdout:
            if line.startswith('[Event "'):
                if tags:
                    yield tags, has_moves
                tags, has_moves = {}, False
            match = TAG.fullmatch(line)
            if match:
                tags[match[1]] = match[2]
            elif re.match(r"^\s*1\.(?!\.)\s*[a-hKQNBR0O]", line):
                has_moves = True
        if tags:
            yield tags, has_moves
        if process.wait():
            raise ValueError(f"Cannot read {path}")


def long_classical(control):
    control = control.strip().lower()
    if re.search(r"\b(?:rapid|blitz|bullet)\b", control):
        return False
    hours = re.search(r"\b(\d+)\s*(?:hours?|hrs?|h)\b", control)
    minutes = re.search(r"\b(\d+)\s*(?:minutes?|mins?|m)\b", control)
    if hours:
        return 60 * int(hours[1]) + (int(minutes[1]) if minutes else 0) >= 90
    if minutes:
        return int(minutes[1]) >= 90
    clock = re.match(r"^(?:\d+/)?(\d+)\s*[+:]", control)
    if clock:
        base = int(clock[1])
        # PGN numeric controls use seconds. Broadcast short forms such as
        # 90+30 describe minutes plus increment; accept the common long forms.
        return base >= 5400 or re.fullmatch(r"(?:90|100|120)\s*\+\s*(?:0|30|60)", control) is not None
    return False


def normalize(tags, has_moves):
    if (
        not has_moves
        or tags.get("Variant") != "Standard"
        or tags.get("SetUp") == "1"
        or tags.get("Result") not in OUTCOMES
        or not long_classical(tags.get("TimeControl", ""))
        or re.search(r"lichess\.org|chess\.com|\bonline\b", tags.get("Site", ""), re.I)
        or tags.get("Site", "") in ("", "?")
    ):
        return None
    try:
        day = date.fromisoformat(tags.get("Date", "").replace(".", "-"))
        utcd = date.fromisoformat(tags.get("UTCDate", "").replace(".", "-"))
    except ValueError:
        return None
    if abs((day - utcd).days) > 1 or not FIRST_DAY <= day.isoformat() <= LAST_DAY:
        return None
    players = (tags.get("WhiteFideId", ""), tags.get("BlackFideId", ""))
    ratings = (tags.get("WhiteElo", ""), tags.get("BlackElo", ""))
    if (
        players[0] == players[1]
        or any(not re.fullmatch(r"[1-9][0-9]{4,9}", player) for player in players)
        or any(not re.fullmatch(r"[0-9]{4}", rating) or int(rating) < MINIMUM_ELO for rating in ratings)
    ):
        return None
    return day.isoformat(), *players, OUTCOMES[tags["Result"]]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, help="Directory with monthly .pgn.zst files")
    parser.add_argument("output", type=Path, help="Local output JSON. Keep outside the public repo")
    args = parser.parse_args()
    provenance = []
    unique = {}
    conflicts = set()
    files = args.archives / "sha256sums.txt"
    upstream = {filename.lstrip("*"): hash_value for hash_value, filename in
                (line.split() for line in files.read_text().splitlines() if line.strip())}
    eligible = 0
    for month in MONTHS:
        path = args.archives / f"lichess_db_broadcast_{month}.pgn.zst"
        checksum = digest(path)
        if checksum != upstream.get(path.name):
            raise ValueError(f"Unexpected SHA-256 for {path.name}")
        provenance.append({"url": ARCHIVE + path.name, "sha256": checksum})
        for tags, has_moves in pgn_games(path):
            row = normalize(tags, has_moves)
            if row is None:
                continue
            eligible += 1
            *key, outcome = row
            key = tuple(key)
            if key in unique and unique[key] != outcome:
                conflicts.add(key)
            unique[key] = outcome
    games = [dict(zip(("date", "white", "black", "outcome"), (*key, unique[key])))
             for key in sorted(unique) if key not in conflicts]
    if not games:
        raise ValueError("No eligible games")
    events = {}
    for number, game in enumerate(games, 1):
        day = (date.fromisoformat(game["date"]) - date(2000, 1, 3)).days
        finish = [{"racer_id": str(game[side]), "side": side,
                   "place": 1 if game["outcome"] in (side, "draw") else 2}
                  for side in ("white", "black")]
        events.setdefault(day, []).append({"field_id": f"game-{number}", "pool_id": "chess", "finish": finish})
    write_collection(args.output, "Classical chess",
                     [{"day": day, "fields": fields} for day, fields in events.items()],
                     {"name": "Lichess Broadcasts", "url": ARCHIVE, "license": LICENSE,
                      "archives": provenance, "eligibleBeforeDeduplication": eligible,
                      "conflictingKeysRemoved": len(conflicts)})
    print(Counter(game["date"][:7] for game in games))
    print(Counter(game["outcome"] for game in games))


if __name__ == "__main__":
    main()

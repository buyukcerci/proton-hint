#!/usr/bin/env python3
"""Turn a monthly ProtonDB data export into the small file proton-hint reads.

Usage:
    build_summary.py DUMP OUT           DUMP is a reports_*.tar.gz or the JSON inside it
    build_summary.py --force DUMP OUT   the same, without comparing with the data already in OUT
    build_summary.py --latest REPO      print the git id and path of the newest export in a protondb-data clone

Only the standard library is used, so the weekly job has nothing to install.
The output is derived from ProtonDB's reports and stays under the ODbL.
"""
import calendar
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import tarfile
import time
from collections import defaultdict

# Raise this when a row changes shape. backend/reports.lua refuses a number it doesn't know, and a
# row that isn't written as it expects. Installed plugins fetch this file, so they'd stop getting news.
FORMAT = 3
SOURCE = "ProtonDB reports, https://github.com/bdefore/protondb-data"
LICENSE = "ODbL 1.0, http://opendatacommons.org/licenses/odbl/1.0/"
WINDOW_DAYS = 365
RECENT_DAYS = 60   # these win over the year when they clearly say something else
OPTIONS = ("official", "experimental", "ge", "native", "older")
MIN_LISTED = 3     # fewer reports than this: the game is left out of the file
MIN_REPORTS = 10   # needed before anything is said about a game or an option
MIN_GAP = 0.20     # how much better another option must be than the default
ALPHA = 0.05
RECENT_ALPHA = 0.01
BROKEN_BELOW = 0.40
GOOD_FROM = 0.80

# An export that breaks one of these is not written over the data we have.
MIN_GAMES = 1000
MAX_BAD = 0.01           # reports that can't be read, or answer neither yes nor no
MAX_CHANGE = 0.15        # in the number of games, and of games with a verdict
MAX_VERDICT_SHIFT = 0.10 # in any one verdict's share
MAX_SLOW_CHANGE = 0.30   # in the number of answers about slowdowns
MAX_AGE_DAYS = 75        # the longest wait between two exports so far was 62 days

DAY = 86400
MONTHS = {m: i + 1 for i, m in enumerate(
    "jan feb mar apr may jun jul aug sep oct nov dec".split())}
DECK_GPUS = ("vangogh", "van gogh", "sephiroth",
             "custom gpu 0405", "custom gpu 0932", "custom gpu 1435")


def dump_date(name):
    """reports_nov1_2026.tar.gz -> (2026, 11, 1), or None for anything else."""
    m = re.search(r"reports_([a-z]{3})[a-z]*(\d{1,2})_(\d{4})\.(?:tar\.gz|json)$", name)
    if not m or m[1] not in MONTHS:
        return None
    return int(m[3]), MONTHS[m[1]], int(m[2])


def latest_dump(names, now=None):
    """The newest export. Stops when a name is new to us or the newest is old, so nobody misses that."""
    exports = [n for n in names if not n.endswith(".md")]
    unknown = [n for n in exports if not dump_date(n)]
    if unknown or not exports:
        raise SystemExit(f"ProtonDB's exports have names this script doesn't know: {unknown[:3]}")
    newest = max(exports, key=dump_date)
    age = ((now or time.time()) - calendar.timegm((*dump_date(newest), 0, 0, 0))) / DAY
    if age > MAX_AGE_DAYS:
        raise SystemExit(f"no new export for {age:.0f} days, the newest is {newest}")
    return newest


def gpu_brand(gpu):
    g = (gpu or "").lower()
    if any(s in g for s in ("nvidia", "geforce", "rtx")):
        return "nvidia"
    if any(s in g for s in DECK_GPUS):
        return "deck"
    if "amd" in g or "radeon" in g:
        return "amd"
    return "other"


def _lf(n):
    return math.lgamma(n + 1)


def fisher(a, n, b, m):
    """Two-sided Fisher exact test for a of n against b of m."""
    k, total = a + b, n + m
    base = _lf(n) + _lf(m) - _lf(total) + _lf(k) + _lf(total - k)

    def p(x):
        return math.exp(base - _lf(x) - _lf(n - x) - _lf(k - x) - _lf(m - k + x))

    p0 = p(a) * (1 + 1e-9)
    return min(1.0, sum(q for q in map(p, range(max(0, k - m), min(k, n) + 1)) if q <= p0))


def clearly_better(a, b):
    """True when option a ([reports, positive]) beats option b beyond chance."""
    if a[0] < MIN_REPORTS or b[0] < MIN_REPORTS:
        return False
    return (a[1] / a[0] - b[1] / b[0] >= MIN_GAP
            and fisher(a[1], a[0], b[1], b[0]) < ALPHA)


def verdict(c):
    """One letter for what the community's reports say about a game.

    ? too few reports   x mostly does not work   d the default is fine
    g GE-Proton is clearly better   e Experimental is clearly better
    n native build   m mixed
    """
    total = sum(v[0] for v in c.values())
    if total < MIN_REPORTS:
        return "?"
    default = c["official"]
    # Before "x": a game most people can't run on the default may still have a way to run.
    for option, letter in (("ge", "g"), ("experimental", "e")):
        if clearly_better(c[option], default):
            return letter
    good = sum(v[1] for v in c.values()) / total
    if good < BROKEN_BELOW:
        return "x"
    share = default[1] / default[0] if default[0] else 0
    if default[0] >= MIN_REPORTS:
        return "d" if share >= GOOD_FROM else "m"
    fine = share >= GOOD_FROM and all(
        c[o][0] < MIN_REPORTS or c[o][1] / c[o][0] - share < MIN_GAP
        for o in ("ge", "experimental"))
    if default[0] >= 5 and fine:
        return "d"
    native = c["native"]
    if native[0] > total / 2 and native[1] / native[0] >= GOOD_FROM:
        return "n"
    # A handful of good reports on the default counts when the rest agree with it.
    if good >= GOOD_FROM:
        if fine:
            return "d"
        if not default[0]:
            return "?"  # everything works, but nobody tried the default
    return "m"


def worse_than_default(c):
    """Letters of the options that do clearly worse than the default."""
    return "".join(letter for option, letter in (("ge", "g"), ("experimental", "e"))
                   if clearly_better(c["official"], c[option]))


def read_report(r):
    """The parts of one report we use. Raises when something else stands in their place."""
    steam = r["app"].get("steam") or {}
    appid = str(steam.get("appId") or "")
    if not (appid.isascii() and appid.isdigit()):
        appid = None
    q = r["responses"]
    if q.get("variant") and q.get("verdict") not in ("yes", "no"):
        raise ValueError("verdict is neither yes nor no")
    brand = gpu_brand((r.get("systemInfo") or {}).get("gpu"))
    return appid, r["timestamp"] + 0, q.get("variant"), q.get("verdict") == "yes", brand, q.get("performanceFaults")


def summarise(reports, until=None):
    """`until`: when the export was made. Reports dated later are mistakes and would move the window."""
    until = until or time.time()
    good, bad = [], 0
    for r in reports:
        try:
            row = read_report(r)
        except (AttributeError, KeyError, TypeError, ValueError):
            bad += 1
            continue
        if row[1] > until:
            bad += 1
        else:
            good.append(row)
    if not good or bad > MAX_BAD * len(reports):
        raise SystemExit(f"{bad} of {len(reports)} reports can't be read, the export may have changed")
    newest = max(row[1] for row in good)
    in_window = [row for row in good if row[0] is not None and row[1] >= newest - WINDOW_DAYS * DAY]
    year = tally(in_window)
    recent = tally(row for row in in_window if row[1] >= newest - RECENT_DAYS * DAY)
    games = {}
    for appid in sorted(year, key=int):
        t, days = year[appid], WINDOW_DAYS
        if sum(v[0] for v in t["counts"].values()) + t["unnamed"] < MIN_LISTED:
            continue
        if appid in recent and recent_wins(recent[appid]["counts"], t["counts"]):
            t, days = recent[appid], RECENT_DAYS
        games[appid] = [
            verdict(t["counts"]),
            worse_than_default(t["counts"]),
            days,
            [n for o in OPTIONS for n in t["counts"][o]] + [t["unnamed"]],
            [n for k in ("amd", "nvidia", "all") for n in t["slow"][k]],
        ]
    return {"v": FORMAT, "through": time.strftime("%Y-%m-%d", time.gmtime(newest)), "games": games}


def tally(rows):
    """What the reports say about each game: [reports, positive] per option, and the slowdown answers."""
    games = defaultdict(lambda: {"counts": {o: [0, 0] for o in OPTIONS}, "unnamed": 0,
                                 "slow": {k: [0, 0] for k in ("amd", "nvidia", "all")}})
    for appid, _, variant, works, brand, faults in rows:
        game = games[appid]
        if variant in OPTIONS:
            game["counts"][variant][0] += 1
            game["counts"][variant][1] += works
        else:
            game["unnamed"] += 1  # this report doesn't say which Proton it is about
        # The slowdown note is for desktops, so Steam Deck reports stay out.
        if faults and brand != "deck":
            for key in {brand, "all"} & {"amd", "nvidia", "all"}:
                game["slow"][key][0] += faults == "yes"
                game["slow"][key][1] += 1
    return games


def recent_wins(recent, year):
    """True when a game works clearly better or worse lately than in the rest of the year."""
    def total(c):
        return sum(v[0] for v in c.values()), sum(v[1] for v in c.values())

    (n, good), (all_n, all_good) = total(recent), total(year)
    m, before = all_n - n, all_good - good
    if n < MIN_REPORTS or m < MIN_REPORTS:
        return False
    if abs(good / n - before / m) < MIN_GAP or fisher(good, n, before, m) >= RECENT_ALPHA:
        return False
    # Two months can be too short to compare options. That is no reason to drop a pick the year supports.
    return not (verdict(year) in "ge" and verdict(recent) in "m?")


def check(new, old=None):
    """Stops when an export looks broken: too small, or too different from the data we have."""
    if len(new["games"]) < MIN_GAMES:
        raise SystemExit(f"only {len(new['games'])} games, refusing to replace the data")
    if not old:
        return

    def compare(what, now, before, limit):
        if abs(now - before) > limit * before:
            raise SystemExit(f"{what} went from {before} to {now}, refusing to replace the data")

    def judged(games):
        letters = [row[0] for row in games.values() if row[0] != "?"]
        return {letter: letters.count(letter) for letter in "gedmxn"}, len(letters)

    if new["through"] < old["through"]:
        raise SystemExit(f"reports end on {new['through']}, before the {old['through']} we have")
    compare("the number of games", len(new["games"]), len(old["games"]), MAX_CHANGE)
    (now, all_now), (before, all_before) = judged(new["games"]), judged(old["games"])
    compare("games with a verdict", all_now, all_before, MAX_CHANGE)
    for letter in now:
        if abs(now[letter] / all_now - before[letter] / all_before) > MAX_VERDICT_SHIFT:
            raise SystemExit(f"games with verdict {letter} went from {before[letter]} of {all_before} "
                             f"to {now[letter]} of {all_now}, refusing to replace the data")
    compare("answers about slowdowns", sum(r[-1][5] for r in new["games"].values()),
            sum(r[-1][5] for r in old["games"].values()), MAX_SLOW_CHANGE)
    if not sum(r[-1][4] for r in new["games"].values()):
        raise SystemExit("nobody reports slowdowns, refusing to replace the data")


def load(path):
    if not path.endswith(".tar.gz"):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    # Read the one JSON member straight from the archive; nothing is unpacked to disk.
    with tarfile.open(path, "r:gz") as tar:
        for member in tar:
            if member.isfile() and member.name.endswith(".json"):
                return json.load(tar.extractfile(member))
    raise SystemExit(f"no JSON file in {path}")


def git_id(path):
    """The id git gives the file. An export uploaded again under its old name gets another one."""
    with open(path, "rb") as f:
        digest = hashlib.sha1(b"blob %d\0" % os.path.getsize(path))
        while chunk := f.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def main(argv):
    if len(argv) == 3 and argv[1] == "--latest":
        lines = subprocess.run(["git", "-C", argv[2], "ls-tree", "HEAD", "reports/"],
                               check=True, capture_output=True, text=True).stdout.splitlines()
        ids = {path: meta.split()[2] for meta, path in (line.split("\t", 1) for line in lines)}
        newest = latest_dump(ids)
        print(ids[newest], newest)
        return
    force = argv[1:2] == ["--force"]
    paths = argv[1 + force:]
    if len(paths) != 2:
        raise SystemExit(__doc__)
    dump, out = paths
    date = dump_date(os.path.basename(dump))
    # The export of November 1 holds reports from November 2: allow for that and for time zones.
    until = calendar.timegm((*date, 0, 0, 0)) + 3 * DAY if date else None
    summary = {"source": SOURCE, "license": LICENSE, "dump": os.path.basename(dump), "blob": git_id(dump),
               **summarise(load(dump), until)}
    old = None
    if not force and os.path.exists(out):
        with open(out, encoding="utf-8") as f:
            old = json.load(f)
    check(summary, old)
    # A stopped run must not leave half a file behind.
    with open(out + ".new", "w", encoding="utf-8") as f:
        json.dump(summary, f, separators=(",", ":"))
        f.write("\n")
    os.replace(out + ".new", out)
    print(f"{len(summary['games'])} games, reports through {summary['through']}")


if __name__ == "__main__":
    main(sys.argv)

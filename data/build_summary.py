#!/usr/bin/env python3
"""Turn a monthly ProtonDB data export into the small file proton-hint reads.

Usage:
    build_summary.py DUMP OUT       DUMP is a reports_*.tar.gz or the JSON inside it
    build_summary.py --latest REPO  print the path of the newest export in a protondb-data clone

Only the standard library is used, so the monthly job has nothing to install.
The output is derived from ProtonDB's reports and stays under the ODbL.
"""
import json
import math
import os
import re
import subprocess
import sys
import tarfile
import time
from collections import defaultdict

FORMAT = 1
WINDOW_DAYS = 365
OPTIONS = ("official", "experimental", "ge", "native", "older")
MIN_LISTED = 3     # fewer reports than this: the game is left out of the file
MIN_REPORTS = 10   # needed before anything is said about a game or an option
MIN_GAP = 0.20     # how much better another option must be than the default
ALPHA = 0.05
BROKEN_BELOW = 0.40
GOOD_FROM = 0.80

MONTHS = {m: i + 1 for i, m in enumerate(
    "jan feb mar apr may jun jul aug sep oct nov dec".split())}
DECK_GPUS = ("vangogh", "van gogh", "sephiroth",
             "custom gpu 0405", "custom gpu 0932", "custom gpu 1435")


def dump_date(name):
    """reports_nov1_2026.tar.gz -> (2026, 11, 1), or None for anything else."""
    m = re.search(r"reports_([a-z]{3})[a-z]*(\d{1,2})_(\d{4})\.tar\.gz$", name)
    if not m or m[1] not in MONTHS:
        return None
    return int(m[3]), MONTHS[m[1]], int(m[2])


def latest_dump(names):
    dated = [(dump_date(n), n) for n in names]
    return max((d, n) for d, n in dated if d)[1]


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
    if sum(v[1] for v in c.values()) / total < BROKEN_BELOW:
        return "x"
    default = c["official"]
    if default[0] >= MIN_REPORTS:
        for option, letter in (("ge", "g"), ("experimental", "e")):
            if clearly_better(c[option], default):
                return letter
        return "d" if default[1] / default[0] >= GOOD_FROM else "m"
    share = default[1] / default[0] if default[0] else 0
    if default[0] >= 5 and share >= GOOD_FROM and all(
            c[o][0] < MIN_REPORTS or c[o][1] / c[o][0] - share < MIN_GAP
            for o in ("ge", "experimental")):
        return "d"
    native = c["native"]
    if native[0] > total / 2 and native[1] / native[0] >= GOOD_FROM:
        return "n"
    return "m"


def worse_than_default(c):
    """Letters of the options that do clearly worse than the default."""
    return "".join(letter for option, letter in (("ge", "g"), ("experimental", "e"), ("older", "o"))
                   if clearly_better(c["official"], c[option]))


def summarise(reports):
    newest = max(r["timestamp"] for r in reports)
    cutoff = newest - WINDOW_DAYS * 86400
    counts = defaultdict(lambda: {o: [0, 0] for o in OPTIONS})
    slow = defaultdict(lambda: {k: [0, 0] for k in ("amd", "nvidia", "all")})
    for r in reports:
        appid = str((r["app"].get("steam") or {}).get("appId") or "")
        if r["timestamp"] < cutoff or not appid.isdigit():
            continue
        q = r["responses"]
        if q.get("variant") in OPTIONS:
            c = counts[appid][q["variant"]]
            c[0] += 1
            c[1] += q.get("verdict") == "yes"
        # The slowdown note is for desktops, so Steam Deck reports stay out.
        brand = gpu_brand((r.get("systemInfo") or {}).get("gpu"))
        if q.get("performanceFaults") and brand != "deck":
            for key in {brand, "all"} & {"amd", "nvidia", "all"}:
                slow[appid][key][0] += q["performanceFaults"] == "yes"
                slow[appid][key][1] += 1
    games = {}
    for appid in sorted(counts, key=int):
        c = counts[appid]
        if sum(v[0] for v in c.values()) < MIN_LISTED:
            continue
        games[appid] = [
            verdict(c),
            worse_than_default(c),
            [n for o in OPTIONS for n in c[o]],
            [n for k in ("amd", "nvidia", "all") for n in slow[appid][k]],
        ]
    return {"v": FORMAT, "through": time.strftime("%Y-%m-%d", time.gmtime(newest)), "games": games}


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


def main(argv):
    if len(argv) == 3 and argv[1] == "--latest":
        names = subprocess.run(["git", "-C", argv[2], "ls-tree", "--name-only", "HEAD", "reports/"],
                               check=True, capture_output=True, text=True).stdout.split()
        print(latest_dump(names))
        return
    if len(argv) != 3:
        raise SystemExit(__doc__)
    summary = {"dump": os.path.basename(argv[1]), **summarise(load(argv[1]))}
    if len(summary["games"]) < 1000:
        raise SystemExit(f"only {len(summary['games'])} games, refusing to replace the data")
    with open(argv[2], "w", encoding="utf-8") as f:
        json.dump(summary, f, separators=(",", ":"))
        f.write("\n")
    print(f"{len(summary['games'])} games, reports through {summary['through']}")


if __name__ == "__main__":
    main(sys.argv)

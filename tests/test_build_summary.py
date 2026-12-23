import copy
import io
import json
import subprocess
import sys
import tarfile
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent / "data"))
import build_summary as b


NOV_1_2026 = 1793491200


def c(**kw):
    return {o: list(kw.get(o, (0, 0))) for o in b.OPTIONS}


def test_latest_dump_goes_by_date_not_by_name():
    names = ["reports/reports_sep1_2026.tar.gz", "reports/reports_nov1_2026.tar.gz",
             "reports/reports_oct5_2024.tar.gz", "reports/README.md"]
    assert b.latest_dump(names, now=NOV_1_2026) == "reports/reports_nov1_2026.tar.gz"


@pytest.mark.parametrize("name", ["reports_2026_12_01.tar.gz", "reports_dec1_2026.zip", "reports_dec1_2026.tar.xz",
                                  "Reports_Dec1_2026.tar.gz"])
def test_an_export_with_an_unknown_name_is_not_passed_over(name):
    with pytest.raises(SystemExit, match="doesn't know"):
        b.latest_dump(["reports/reports_nov1_2026.tar.gz", "reports/" + name], now=NOV_1_2026)


def test_a_long_wait_for_an_export_is_reported():
    names = ["reports/reports_nov1_2026.tar.gz"]
    assert b.latest_dump(names, now=NOV_1_2026 + 74 * b.DAY)
    with pytest.raises(SystemExit, match="no new export for 76 days"):
        b.latest_dump(names, now=NOV_1_2026 + 76 * b.DAY)


def test_verdicts():
    assert b.verdict(c(official=(5, 5))) == "?"
    assert b.verdict(c(official=(20, 19))) == "d"
    assert b.verdict(c(official=(20, 12))) == "m"
    assert b.verdict(c(official=(21, 1))) == "x"
    assert b.verdict(c(native=(12, 12), official=(2, 2))) == "n"
    # Assetto Corsa in the November 2026 export
    assert b.verdict(c(official=(10, 2), experimental=(6, 3), ge=(76, 62), older=(4, 3))) == "g"


def test_a_clearly_better_option_comes_before_not_working():
    # skate. in the November 2026 export
    assert b.verdict(c(official=(15, 1), experimental=(13, 10), ge=(5, 2))) == "e"


def test_games_that_work_are_not_mixed():
    # Resident Evil 7 and Saints Row 2: few reports on the default, all of them good
    assert b.verdict(c(official=(3, 3), ge=(18, 18))) == "d"
    assert b.verdict(c(official=(3, 3), experimental=(3, 3), ge=(5, 5), native=(1, 1))) == "d"
    # AKIBA'S TRIP: nobody tried the default, so there is nothing to say about it
    assert b.verdict(c(ge=(13, 13))) == "?"
    assert b.verdict(c(official=(3, 3), ge=(18, 9))) == "m"
    assert b.verdict(c(official=(3, 1), ge=(18, 18))) == "m"


def test_a_gap_that_chance_explains_is_not_a_pick():
    assert b.verdict(c(official=(10, 7), ge=(10, 10))) == "m"


def test_worse_options():
    assert b.worse_than_default(c(official=(195, 159), experimental=(99, 57))) == "e"
    assert b.worse_than_default(c(official=(20, 19), ge=(5, 0))) == ""


def test_fisher_known_value():
    # The classic tea-tasting table: 3 of 4 against 1 of 4
    assert abs(b.fisher(3, 4, 1, 4) - 0.4857142857) < 1e-9


def report(appid="10", gpu="AMD Radeon RX 7800 XT", pf="no", variant="official", ts=1_000_000_000, works=True):
    return {"app": {"steam": {"appId": appid}}, "timestamp": ts, "systemInfo": {"gpu": gpu},
            "responses": {"variant": variant, "verdict": "yes" if works else "no", "performanceFaults": pf}}


def test_summarise_splits_brands_and_drops_deck_and_old_reports():
    reports = [report(pf="yes"), report(gpu="NVIDIA GeForce RTX 4070"),
               report(gpu="AMD Custom GPU 0405", pf="yes"), report(gpu="Intel Arc"),
               report(ts=1_000_000_000 - 366 * 86400), report(appid="None"), report(appid="20")]
    s = b.summarise(reports)
    assert list(s["games"]) == ["10"]
    v, worse, days, counts, slow = s["games"]["10"]
    assert (v, worse, days, counts) == ("?", "", 365, [4, 4] + [0] * 9)
    assert slow == [1, 1, 0, 1, 1, 3]


def test_reports_that_name_no_known_proton_are_counted_but_not_judged():
    s = b.summarise([report(), report(variant="notListed"), report(variant=None)])
    assert s["games"]["10"] == ["?", "", 365, [1, 1] + [0] * 8 + [2], [0, 3, 0, 0, 0, 3]]


def game(recent, before):
    """The row of a game with { option: (reports, positive) } in the last 60 days and in the months before."""
    reports = []
    for when, options in ((1_000_000_000, recent), (1_000_000_000 - 61 * b.DAY, before)):
        for option, (n, good) in options.items():
            reports += [report(variant=option, ts=when, works=i < good) for i in range(n)]
    return b.summarise(reports + [report(appid="20")])["games"]["10"]


def test_the_last_two_months_win_when_they_clearly_differ():
    # FOR HONOR in the November 2026 export: it stopped working in September
    row = game({"official": (16, 1), "experimental": (2, 1), "ge": (2, 0)}, {"official": (35, 33)})
    assert row[:4] == ["x", "", 60, [16, 1, 2, 1, 2, 0, 0, 0, 0, 0, 0]]
    assert row[4][5] == 20
    # And the other way round: repaired
    assert game({"official": (15, 15)}, {"official": (40, 5)})[:3] == ["d", "", 60]


@pytest.mark.parametrize("recent, before, verdict", [
    ({"official": (9, 0)}, {"official": (40, 39)}, "m"),     # too few lately
    ({"official": (20, 15)}, {"official": (40, 36)}, "d"),   # too small a gap
    ({"official": (10, 6)}, {"official": (20, 19)}, "d"),    # chance explains it
    ({"official": (12, 2)}, {"official": (9, 9)}, "m"),      # hardly anything to compare with
])
def test_otherwise_the_year_counts(recent, before, verdict):
    assert game(recent, before)[::2][:2] == [verdict, 365]


def test_a_pick_survives_two_months_that_are_too_short_to_compare():
    # skate. in the November 2026 export: Experimental works, only four recent reports are about the default
    row = game({"official": (4, 1), "experimental": (10, 10), "ge": (4, 2)}, {"official": (11, 0), "experimental": (3, 0), "ge": (1, 0)})
    assert row[:3] == ["e", "", 365]
    row = game({"experimental": (12, 12)}, {"official": (15, 1), "experimental": (12, 8)})
    assert row[:3] == ["e", "", 365]


BAD = [{}, None, {**report(), "app": None}, {**report(), "responses": None}, {**report(), "timestamp": None},
       {**report(), "systemInfo": {"gpu": 5}}, {**report(), "responses": {"variant": "ge", "verdict": True}}]


@pytest.mark.parametrize("bad", BAD)
def test_one_unreadable_report_is_skipped(bad):
    assert b.summarise([report()] * 200 + [bad]) == b.summarise([report()] * 200)


def test_many_unreadable_reports_stop_the_run():
    with pytest.raises(SystemExit, match="can't be read"):
        b.summarise([report()] * 200 + [{}] * 5)


def test_an_app_id_that_only_looks_like_a_number_is_skipped():
    assert list(b.summarise([report()] * 3 + [report(appid="\u00b2")] * 3)["games"]) == ["10"]


def test_a_report_from_the_future_does_not_move_the_window():
    reports = [report()] * 200
    until = 1_000_000_000 + 3 * b.DAY
    assert b.summarise(reports + [report(ts=until + 200 * b.DAY)], until) == b.summarise(reports, until)


def summary(games=2000, through="2026-11-02"):
    """80% fine, 15% mixed, 5% not working, as in the real data."""
    letters = ["d"] * 16 + ["m"] * 3 + ["x"]
    return {"through": through, "games": {str(i): [letters[i % 20], "", 365, [10, 9] + [0] * 9, [0, 0, 0, 0, 1, 10]]
                                          for i in range(1, games + 1)}}


def test_check_accepts_the_usual_monthly_change():
    b.check(summary(2100, "2026-12-01"), summary())
    b.check(summary())


def broken(change):
    new = copy.deepcopy(summary())
    for i, row in enumerate(new["games"].values()):
        change(i, row)
    return new


@pytest.mark.parametrize("new, why", [
    (summary(900), "only 900 games"),
    (summary(1600), "the number of games"),
    (summary(through="2026-10-01"), "before"),
    (broken(lambda i, row: row.__setitem__(0, "x")), "verdict e|verdict d"),
    (broken(lambda i, row: i % 2 and row.__setitem__(0, "?")), "games with a verdict"),
    (broken(lambda i, row: row.__setitem__(4, [0] * 6)), "answers about slowdowns"),
    (broken(lambda i, row: row.__setitem__(4, [0, 0, 0, 0, 0, 10])), "nobody reports slowdowns"),
])
def test_check_refuses_a_broken_export(new, why):
    with pytest.raises(SystemExit, match=why):
        b.check(new, summary())


def export(path, reports):
    data = json.dumps(reports).encode()
    with tarfile.open(path, "w:gz") as tar:
        info = tarfile.TarInfo("reports_piiremoved.json")
        info.size = len(data)
        tar.addfile(info, io.BytesIO(data))


def test_main_writes_only_whole_and_checked_files(tmp_path):
    dump, out = tmp_path / "reports_nov1_2026.tar.gz", tmp_path / "summary.json"
    reports = [report(appid=str(i), ts=NOV_1_2026, pf="yes") for i in range(1, 1101) for _ in range(10)]
    export(dump, reports)
    b.main(["", str(dump), str(out)])
    first = out.read_text()
    s = json.loads(first)
    assert (len(s["games"]), s["v"], s["dump"]) == (1100, b.FORMAT, dump.name)
    assert "ODbL" in s["license"] and "ProtonDB" in s["source"]
    assert s["blob"] == subprocess.run(["git", "hash-object", str(dump)], capture_output=True, text=True).stdout.strip()

    export(dump, reports[:9000])
    with pytest.raises(SystemExit, match="refusing"):
        b.main(["", str(dump), str(out)])
    assert out.read_text() == first
    whole = dump.read_bytes()
    dump.write_bytes(whole[:len(whole) // 2])
    with pytest.raises(Exception):
        b.main(["", str(dump), str(out)])
    assert out.read_text() == first
    assert sorted(p.name for p in tmp_path.iterdir()) == [dump.name, out.name]

    export(dump, reports[:10_100])
    b.main(["", "--force", str(dump), str(out)])
    assert len(json.loads(out.read_text())["games"]) == 1010


def test_the_data_in_the_repository_is_whole():
    s = json.loads((Path(__file__).parent.parent / "data" / "summary.json").read_text())
    assert s["v"] == b.FORMAT
    b.check(s)
    for verdict, worse, days, counts, slow in s["games"].values():
        assert verdict in "?xdgenm" and set(worse) <= set("ge") and days in (365, 60)
        assert (len(counts), len(slow)) == (len(b.OPTIONS) * 2 + 1, 6)
        assert all(yes <= n for n, yes in zip(counts[0:10:2], counts[1:10:2]))
        assert all(yes <= n for yes, n in zip(slow[::2], slow[1::2]))

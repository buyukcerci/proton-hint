import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "data"))
import build_summary as b


def c(**kw):
    return {o: list(kw.get(o, (0, 0))) for o in b.OPTIONS}


def test_latest_dump_goes_by_date_not_by_name():
    names = ["reports/reports_sep1_2026.tar.gz", "reports/reports_nov1_2026.tar.gz",
             "reports/reports_oct5_2024.tar.gz", "reports/README.md"]
    assert b.latest_dump(names) == "reports/reports_nov1_2026.tar.gz"


def test_verdicts():
    assert b.verdict(c(official=(5, 5))) == "?"
    assert b.verdict(c(official=(20, 19))) == "d"
    assert b.verdict(c(official=(20, 12))) == "m"
    assert b.verdict(c(official=(21, 1))) == "x"
    assert b.verdict(c(native=(12, 12), official=(2, 2))) == "n"
    # Assetto Corsa in the November 2026 export
    assert b.verdict(c(official=(10, 2), experimental=(6, 3), ge=(76, 62), older=(4, 3))) == "g"


def test_a_gap_that_chance_explains_is_not_a_pick():
    assert b.verdict(c(official=(10, 7), ge=(10, 10))) == "m"


def test_worse_options():
    assert b.worse_than_default(c(official=(195, 159), experimental=(99, 57))) == "e"
    assert b.worse_than_default(c(official=(20, 19), ge=(5, 0))) == ""


def test_fisher_known_value():
    # The classic tea-tasting table: 3 of 4 against 1 of 4
    assert abs(b.fisher(3, 4, 1, 4) - 0.4857142857) < 1e-9


def report(appid="10", gpu="AMD Radeon RX 7800 XT", pf="no", variant="official", ts=1_000_000_000):
    return {"app": {"steam": {"appId": appid}}, "timestamp": ts, "systemInfo": {"gpu": gpu},
            "responses": {"variant": variant, "verdict": "yes", "performanceFaults": pf}}


def test_summarise_splits_brands_and_drops_deck_and_old_reports():
    reports = [report(pf="yes"), report(gpu="NVIDIA GeForce RTX 4070"),
               report(gpu="AMD Custom GPU 0405", pf="yes"), report(gpu="Intel Arc"),
               report(ts=1_000_000_000 - 366 * 86400), report(appid="None"), report(appid="20")]
    s = b.summarise(reports)
    assert list(s["games"]) == ["10"]
    v, worse, counts, slow = s["games"]["10"]
    assert (v, worse, counts[:2]) == ("?", "", [4, 4])
    assert slow == [1, 1, 0, 1, 1, 3]

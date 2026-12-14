"""Thunder chance and sky cover from the NWS grid forecast, hour by hour:
an afternoon storm chance never stands for the whole day, and a sight
fisher's window looks for bright, calm hours."""

from __future__ import annotations

from datetime import date

from app.domain.outlook import STORM_WINDOW_NOTE, storm_spans
from app.domain.personalize import your_window
from app.domain.preferences import FishingTime, PreferencesOut
from app.domain.timing import hourly_percent_for_day
from app.providers.nws import parse_grid_percent

TZ = "America/New_York"


def _grid(name: str, *values: tuple[str, float]) -> dict[str, object]:
    return {
        "properties": {
            name: {"values": [{"validTime": t, "value": v} for t, v in values]}
        }
    }


def test_thunder_chance_is_read_per_hour_and_clamped() -> None:
    hours = parse_grid_percent(
        _grid(
            "probabilityOfThunder",
            ("2026-07-14T18:00:00+00:00/PT2H", 40),
            ("2026-07-14T20:00:00+00:00/PT1H", 140),
        ),
        "probabilityOfThunder",
    )
    assert [(h.time.hour, h.value) for h in hours] == [(18, 40), (19, 40), (20, 100)]
    assert parse_grid_percent({"properties": {}}, "skyCover") == []


def test_an_afternoon_storm_chance_is_only_those_hours() -> None:
    raw = parse_grid_percent(
        _grid(
            "probabilityOfThunder",
            ("2026-07-14T10:00:00+00:00/PT8H", 5),  # 6 AM-2 PM Eastern
            ("2026-07-14T18:00:00+00:00/PT3H", 45),  # 2-5 PM
            ("2026-07-14T21:00:00+00:00/PT3H", 10),
        ),
        "probabilityOfThunder",
    )
    day = date(2026, 7, 14)
    by_hour = hourly_percent_for_day([(h.time, h.value) for h in raw], day, TZ)
    spans = storm_spans(by_hour, day, TZ)
    assert [(s.start.hour, s.end.hour, s.max_pct) for s in spans] == [(14, 17, 45)]


def _hour(
    hour: int,
    *,
    thunder: float | None = None,
    sky: float | None = None,
    wind: float | None = None,
    tag: str = "high",
) -> dict[str, object]:
    return {
        "hour": hour,
        "time": f"2026-07-14T{hour:02d}:00:00-04:00",
        "level": 65,
        "tag": tag,
        "reasons": [],
        "thunder_pct": thunder,
        "sky_cover_pct": sky,
        "wind_kt": wind,
    }


def test_window_stays_out_of_storm_hours_for_everyone() -> None:
    outlook = {"hours": [_hour(h, thunder=50 if h >= 14 else 0) for h in range(24)]}
    prefs = PreferencesOut(fishing_times=[FishingTime.AFTERNOON, FishingTime.MORNING])
    window = your_window(outlook, None, prefs, TZ)
    assert window is not None
    assert window["end"] < "2026-07-14T14"
    assert "Out of the hours with a chance of thunderstorms" in window["reasons"]


def test_storms_in_every_hour_still_give_a_window_that_says_so() -> None:
    outlook = {"hours": [_hour(h, thunder=50) for h in range(24)]}
    prefs = PreferencesOut(fishing_times=[FishingTime.AFTERNOON])
    window = your_window(outlook, None, prefs, TZ)
    assert window is not None
    assert STORM_WINDOW_NOTE in window["reasons"]


def test_a_sight_fisher_gets_the_bright_calm_hours() -> None:
    def sky(h: int) -> float:
        return 90 if h < 12 else 20

    outlook = {"hours": [_hour(h, sky=sky(h), wind=6) for h in range(24)]}
    times = [FishingTime.MORNING, FishingTime.AFTERNOON]
    sight = your_window(
        outlook, None, PreferencesOut(fishing_times=times, sight_fishing=True), TZ
    )
    assert sight is not None
    assert sight["start"] >= "2026-07-14T12"
    assert sight["end"] <= "2026-07-14T15:59"
    assert any("spotting fish" in r for r in sight["reasons"])
    plain = your_window(outlook, None, PreferencesOut(fishing_times=times), TZ)
    assert plain is not None and plain["start"] < "2026-07-14T12"


def test_no_bright_hours_leaves_a_sight_fishers_window_alone() -> None:
    outlook = {"hours": [_hour(h, sky=95, wind=6) for h in range(24)]}
    prefs = PreferencesOut(fishing_times=[FishingTime.MORNING], sight_fishing=True)
    window = your_window(outlook, None, prefs, TZ)
    assert window is not None
    assert not any("spotting fish" in r for r in window["reasons"])

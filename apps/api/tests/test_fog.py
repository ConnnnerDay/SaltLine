"""Fog from the NWS grid forecast's visibility: hour by hour, never the
whole day (fog can roll in and burn off within an hour or two)."""

from __future__ import annotations

from datetime import UTC, date, datetime

from app.domain.outlook import FOG_WINDOW_NOTE, fog_spans
from app.domain.personalize import _apply_fog_limit, your_window
from app.domain.preferences import FishingTime, PreferencesOut
from app.domain.timing import hourly_visibility_for_day
from app.providers.nws import parse_visibility

TZ = "America/New_York"


def _grid(*values: tuple[str, float]) -> dict[str, object]:
    return {
        "properties": {
            "visibility": {
                "uom": "wmoUnit:m",
                "values": [{"validTime": t, "value": v} for t, v in values],
            }
        }
    }


def test_parse_visibility_expands_each_span_into_hours_in_nm() -> None:
    hours = parse_visibility(
        _grid(
            ("2026-12-14T11:00:00+00:00/PT3H", 926.0),
            ("2026-12-14T14:00:00+00:00/PT1H", 16093.0),
            ("2026-12-14T15:00:00+00:00/P1DT1H", 9260.0),
        )
    )
    assert [h.time.hour for h in hours[:4]] == [11, 12, 13, 14]
    assert hours[0].nm == 0.5
    assert hours[3].nm == 8.7
    assert len(hours) == 3 + 1 + 25


def test_parse_visibility_with_nothing_readable_is_empty() -> None:
    assert parse_visibility({"properties": {}}) == []
    assert parse_visibility(_grid(("garbage", 100.0))) == []


def test_a_foggy_morning_is_only_the_foggy_hours() -> None:
    raw = parse_visibility(
        _grid(
            # 6-9 AM Eastern thick, then clear the rest of the day.
            ("2026-12-14T11:00:00+00:00/PT3H", 400.0),
            ("2026-12-14T14:00:00+00:00/PT10H", 16000.0),
        )
    )
    by_hour = hourly_visibility_for_day(
        [(h.time, h.nm) for h in raw], date(2026, 12, 14), TZ
    )
    spans = fog_spans(by_hour, date(2026, 12, 14), TZ)
    assert len(spans) == 1
    assert (spans[0].start.hour, spans[0].end.hour) == (6, 9)
    assert spans[0].min_nm == 0.2


def test_fog_that_comes_and_goes_is_separate_stretches() -> None:
    by_hour = {5: 0.3, 6: 0.4, 7: 3.0, 8: 0.8, 9: 5.0}
    spans = fog_spans(by_hour, date(2026, 12, 14), TZ)
    assert [(s.start.hour, s.end.hour) for s in spans] == [(5, 7), (8, 9)]


def _hour(hour: int, nm: float | None, tag: str = "high") -> dict[str, object]:
    return {
        "hour": hour,
        "time": f"2026-12-14T{hour:02d}:00:00-05:00",
        "level": 65,
        "tag": tag,
        "reasons": [],
        "visibility_nm": nm,
    }


def test_window_stays_out_of_foggy_hours_under_their_limit() -> None:
    outlook = {
        "hours": [_hour(h, 0.3 if h < 9 else 6.0) for h in range(24)],
    }
    prefs = PreferencesOut(fishing_times=[FishingTime.MORNING], min_visibility_nm=1.0)
    window = your_window(
        outlook, None, prefs, TZ, now=datetime(2026, 12, 14, 5, tzinfo=UTC)
    )
    assert window is not None
    assert datetime.fromisoformat(window["start"]).hour >= 9
    assert any("fog" in r for r in window["reasons"])


def test_all_foggy_hours_still_give_a_window() -> None:
    """Fog everywhere they fish: the window is still shown, not hidden."""
    outlook = {"hours": [_hour(h, 0.3) for h in range(24)]}
    prefs = PreferencesOut(fishing_times=[FishingTime.MORNING], min_visibility_nm=1.0)
    window = your_window(outlook, None, prefs, TZ)
    assert window is not None
    assert FOG_WINDOW_NOTE in window["reasons"]


def test_their_limit_redraws_the_days_fog_and_window_note_only() -> None:
    day = {
        "date": "2026-12-15",
        "score": 70,
        "verdict": "Good",
        "visibility_nm_by_hour": {"6": 1.5, "7": 1.5, "8": 4.0, "14": 6.0},
        "fog": [],
        "best_window": {
            "start": "2026-12-15T06:30:00-05:00",
            "end": "2026-12-15T08:30:00-05:00",
            "reasons": ["Dawn"],
        },
    }
    out = _apply_fog_limit({"days": [day]}, PreferencesOut(min_visibility_nm=2.0), TZ)
    got = out["days"][0]
    assert [(s["start"][11:13], s["end"][11:13]) for s in got["fog"]] == [("06", "08")]
    assert FOG_WINDOW_NOTE in got["best_window"]["reasons"]
    # The day's rating is untouched: fog is a stretch of hours, not the day.
    assert (got["score"], got["verdict"]) == (70, "Good")

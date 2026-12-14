"""Gusts, waves and rain from the NWS grid forecast, hour by hour, and the
"rough forecast" days the hourly forecast doesn't reach."""

from __future__ import annotations

from datetime import UTC, date, datetime

from app.domain.outlook import muddy_water_note, over_spans, rain_by_day
from app.domain.personalize import _apply_hourly_limits, your_window
from app.domain.preferences import FishingTime, PreferencesOut
from app.providers.nws import parse_grid_extras

TZ = "America/New_York"


def test_grid_extras_convert_units_and_spread_rain() -> None:
    grid = {
        "properties": {
            "windGust": {
                "values": [
                    {"validTime": "2026-12-14T12:00:00+00:00/PT1H", "value": 46.3}
                ]
            },
            "waveHeight": {
                "values": [
                    {"validTime": "2026-12-14T12:00:00+00:00/PT2H", "value": 1.0}
                ]
            },
            "quantitativePrecipitation": {
                "values": [
                    {"validTime": "2026-12-14T12:00:00+00:00/PT6H", "value": 12.0}
                ]
            },
        }
    }
    gusts, waves, rain = parse_grid_extras(grid)
    assert [g.value for g in gusts] == [25.0]
    assert [w.value for w in waves] == [3.3, 3.3]
    assert len(rain) == 6 and all(r.value == 2.0 for r in rain)


def test_all_zero_waves_are_a_land_cell_not_flat_water() -> None:
    def grid(*meters: float) -> dict[str, object]:
        return {
            "properties": {
                "waveHeight": {
                    "values": [
                        {
                            "validTime": f"2026-12-14T{12 + i:02d}:00:00+00:00/PT1H",
                            "value": m,
                        }
                        for i, m in enumerate(meters)
                    ]
                }
            }
        }

    assert parse_grid_extras(grid(0, 0, 0))[1] == []
    assert [w.value for w in parse_grid_extras(grid(0, 0.3, 0))[1]] == [0, 1.0, 0]


def test_a_gusty_afternoon_is_only_those_hours() -> None:
    spans = over_spans(
        {9: 12, 13: 22, 14: 26, 15: 18, 16: 24}, date(2026, 12, 14), TZ, 20
    )
    assert [(s.start.hour, s.end.hour, s.peak) for s in spans] == [
        (13, 15, 26),
        (16, 17, 24),
    ]


def test_heavy_rain_notes_that_day_and_the_next_only() -> None:
    rain = rain_by_day(
        [(datetime(2026, 12, 14, 15, tzinfo=UTC), 30.0)]
        + [(datetime(2026, 12, 15, 15, tzinfo=UTC), 2.0)],
        TZ,
    )
    assert muddy_water_note(date(2026, 12, 14), rain) is not None
    note = muddy_water_note(date(2026, 12, 15), rain)
    assert note is not None and "the day before" in note
    assert "forecast" in (muddy_water_note(date(2026, 12, 14), rain) or "")
    assert muddy_water_note(date(2026, 12, 16), rain) is None


def test_their_limits_name_only_the_hours_over_them() -> None:
    conditions = {
        "days": [
            {
                "date": "2026-12-14",
                "gust_kt_by_hour": {"8": 12.0, "14": 24.0},
                "wave_ft_by_hour": {"8": 1.5, "14": 3.5},
            }
        ]
    }
    prefs = PreferencesOut(wind_threshold_kt=15, surf_threshold_ft=2)
    day = _apply_hourly_limits(conditions, prefs, TZ)["days"][0]
    assert [(datetime.fromisoformat(s["start"]).hour) for s in day["gusts"]] == [14]
    assert [(datetime.fromisoformat(s["start"]).hour) for s in day["surf_over"]] == [14]
    assert day["gust_limit_kt"] == 15 and day["surf_limit_ft"] == 2


def _hour(hour: int, gust: float, wave: float) -> dict[str, object]:
    return {
        "hour": hour,
        "time": f"2026-12-14T{hour:02d}:00:00-05:00",
        "level": 65,
        "tag": "high",
        "reasons": [],
        "gust_kt": gust,
        "wave_ft": wave,
    }


def test_window_stays_in_the_hours_under_their_limits() -> None:
    outlook = {
        "hours": [
            _hour(h, gust=10 if h < 11 else 25, wave=4 if h < 9 else 1.5)
            for h in range(24)
        ]
    }
    prefs = PreferencesOut(
        fishing_times=[FishingTime.MORNING, FishingTime.AFTERNOON],
        wind_threshold_kt=15,
        surf_threshold_ft=2,
    )
    window = your_window(outlook, None, prefs, TZ)
    assert window is not None
    assert "2026-12-14T09" <= window["start"] and window["end"] < "2026-12-14T11"
    assert "gusts under your 15 kt limit" in window["reasons"]
    assert "near-shore waves under your 2 ft limit" in window["reasons"]


def test_over_the_limit_all_day_is_not_a_stretch() -> None:
    assert over_spans({h: 30.0 for h in range(24)}, date(2026, 12, 14), TZ, 20) == []


def test_rain_and_cold_are_judged_on_their_usual_hours() -> None:
    from app.domain.personalize import comfort_breaches

    day = {
        "precip_pct": 80,
        "high_f": 58.0,
        # Rain only overnight; a cold dawn under a mild afternoon.
        "rain_pct_by_hour": {"2": 80.0, "7": 10.0, "15": 20.0},
        "temp_f_by_hour": {"7": 41.0, "15": 58.0},
    }
    prefs = PreferencesOut(rain_limit_pct=50, min_air_temp_f=50)
    dawn = comfort_breaches(day, prefs, {6, 7, 8})
    assert dawn == ["41°F at most in your usual hours (your limit 50°F)"]
    afternoon = comfort_breaches(day, prefs, {14, 15, 16})
    assert afternoon == []
    # Without usual hours, the day's own figures, as before.
    whole_day = comfort_breaches(day, prefs, None)
    assert whole_day == ["80% chance of rain (your limit 50%)"]


def test_rainy_stretches_over_their_limit_are_named() -> None:
    conditions = {
        "days": [{"date": "2026-12-14", "rain_pct_by_hour": {"8": 10.0, "15": 70.0}}]
    }
    day = _apply_hourly_limits(conditions, PreferencesOut(rain_limit_pct=50), TZ)[
        "days"
    ][0]
    assert [datetime.fromisoformat(s["start"]).hour for s in day["rain_over"]] == [15]


def test_offshore_wind_is_named_only_for_the_hours_it_blows_off_the_land() -> None:
    from app.domain.outlook import offshore_spans

    day = date(2026, 6, 1)
    # East-facing beach: west wind is off the land. Light W at night,
    # 12 kt W late morning, then the sea breeze swings it onshore.
    direction = {h: 270.0 if h < 13 else 90.0 for h in range(24)}
    wind = {h: 3.0 if h < 9 else 12.0 for h in range(24)}
    spans = offshore_spans(direction, wind, "east", day, "UTC")
    assert len(spans) == 1
    assert spans[0].start.hour == 9 and spans[0].peak == 12.0
    # All day offshore: nothing named (the day's wind already says it).
    assert (
        offshore_spans(
            {h: 270.0 for h in range(24)},
            {h: 10.0 for h in range(24)},
            "east",
            day,
            "UTC",
        )
        == []
    )
    # Islands face every way: no call.
    assert offshore_spans(direction, wind, "hawaii", day, "UTC") == []

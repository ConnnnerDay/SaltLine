from datetime import UTC, datetime

from app.domain.outlook import build_day_outlook
from app.providers.noaa_coops import TidePrediction
from app.providers.nws import MarineDay


def test_day_outlook_scores_each_day_and_splits_tides_by_local_date() -> None:
    days = [
        MarineDay(
            label="Rest Of Today",
            wind_low_kt=5,
            wind_high_kt=10,
            wave_low_ft=1,
            wave_high_ft=2,
        ),
        MarineDay(
            label="Wed", wind_low_kt=25, wind_high_kt=30, wave_low_ft=8, wave_high_ft=10
        ),
        MarineDay(label="Thu"),
    ]
    tides = [
        TidePrediction(
            time=datetime(2026, 11, 17, 17, tzinfo=UTC), kind="high", height_ft=4.0
        ),
        # 03:00 UTC on the 18th is still the 17th in New York.
        TidePrediction(
            time=datetime(2026, 11, 18, 3, tzinfo=UTC), kind="low", height_ft=0.5
        ),
        TidePrediction(
            time=datetime(2026, 11, 18, 18, tzinfo=UTC), kind="high", height_ft=3.8
        ),
    ]
    out = build_day_outlook(
        days,
        now=datetime(2026, 11, 17, 15, tzinfo=UTC),
        tz_name="America/New_York",
        lat=34.2,
        lng=-77.8,
        coast="east",
        water_temperature=None,
        tide_predictions=tides,
    )
    assert [day.label for day in out] == ["Today", "Tomorrow", "Thu"]
    assert str(out[0].date) == "2026-11-17"
    calm, rough, unknown = out
    assert (
        calm.score is not None and rough.score is not None and calm.score > rough.score
    )
    assert unknown.score is None and unknown.verdict == "Unknown"
    assert [t.kind for t in calm.tides] == ["high", "low"]
    assert [t.kind for t in rough.tides] == ["high"]
    assert calm.moon_phase and calm.solunar_rating


def test_each_outlook_day_gets_its_own_tide_factors_and_style_scores() -> None:
    from datetime import date

    from app.providers.astronomy import compute_sun_times

    calm = MarineDay(
        label="Wed", wind_low_kt=5, wind_high_kt=8, wave_low_ft=1, wave_high_ft=2
    )
    sunrise = compute_sun_times(
        datetime(2026, 11, 18, 17, tzinfo=UTC), 34.2, -77.8, "America/New_York"
    ).sunrise
    tides = [TidePrediction(time=sunrise, kind="high", height_ft=4.0)]  # turns at dawn
    kwargs = {
        "now": datetime(2026, 11, 17, 15, tzinfo=UTC),
        "tz_name": "America/New_York",
        "lat": 34.2,
        "lng": -77.8,
        "coast": "east",
        "water_temperature": None,
        "tide_predictions": tides,
    }
    plain = build_day_outlook([calm, calm], **kwargs)  # type: ignore[arg-type]
    tidal = build_day_outlook(
        [calm, calm],
        tide_strength={date(2026, 11, 18): 1.4},
        **kwargs,  # type: ignore[arg-type]
    )
    no_turns = build_day_outlook(
        [calm, calm],
        **{**kwargs, "tide_predictions": []},  # type: ignore[arg-type]
    )
    # Tomorrow's tide turns at dawn (+3 for every style); today's doesn't.
    assert plain[0].score == no_turns[0].score
    assert (plain[1].score or 0) - (no_turns[1].score or 0) == 3
    # Tomorrow is a big tide: surf +2, bridge +5, kayak -3; today unchanged.
    assert tidal[0].score == plain[0].score
    gain = {
        style: (tidal[1].score_by_style[style].score or 0)
        - (plain[1].score_by_style[style].score or 0)
        for style in ("surf", "bridge", "kayak")
    }
    assert gain == {"surf": 2, "bridge": 5, "kayak": -3}


def test_best_window_prefers_the_low_light_edge_with_a_tide_turn() -> None:
    from datetime import timedelta

    from app.domain.outlook import best_window
    from app.providers.astronomy import (
        MoonPhaseName,
        SolunarPeriod,
        SolunarRating,
        SolunarTimes,
        SunTimes,
    )

    rise = datetime(2026, 11, 18, 11, 50, tzinfo=UTC)  # 6:50 AM in New York
    sun = SunTimes(sunrise=rise, sunset=rise + timedelta(hours=10))
    quiet = SolunarTimes(
        major_periods=[],
        minor_periods=[],
        moon_phase=MoonPhaseName.FULL,
        illumination_pct=99,
        rating=SolunarRating.GOOD,
    )
    dusk_turn = [
        TidePrediction(
            time=sun.sunset + timedelta(minutes=20), kind="low", height_ft=0.3
        )
    ]
    window = best_window(sun, dusk_turn, quiet, tz_name="America/New_York")
    assert window is not None
    assert window.reasons[0] == "Dusk, low light"
    assert "low tide turns at 5:10 PM" in window.reasons

    # A major feeding period at dawn, no turns: dawn wins.
    dawn_major = quiet.model_copy(
        update={
            "major_periods": [SolunarPeriod(start=rise, end=rise + timedelta(hours=2))]
        }
    )
    window = best_window(sun, [], dawn_major, tz_name="America/New_York")
    assert window is not None and window.reasons == [
        "Dawn, low light",
        "major feeding period",
    ]

    # Today, after dusk: nothing left.
    assert (
        best_window(
            sun, [], quiet, not_before=sun.sunset + timedelta(hours=2), tz_name="UTC"
        )
        is None
    )


def test_best_window_follows_the_style() -> None:
    from datetime import timedelta

    from app.domain.outlook import best_window
    from app.providers.astronomy import (
        MoonPhaseName,
        SolunarRating,
        SolunarTimes,
        SunTimes,
    )

    rise = datetime(2026, 11, 18, 11, 50, tzinfo=UTC)  # 6:50 AM in New York
    sun = SunTimes(sunrise=rise, sunset=rise + timedelta(hours=10))
    quiet = SolunarTimes(
        major_periods=[],
        minor_periods=[],
        moon_phase=MoonPhaseName.FULL,
        illumination_pct=10,
        rating=SolunarRating.GOOD,
    )
    # High tide right at dawn; dusk falls mid-way through an outgoing.
    tides = [
        TidePrediction(time=rise, kind="high", height_ft=3.0),
        TidePrediction(time=rise + timedelta(hours=6), kind="low", height_ft=0.2),
        TidePrediction(
            time=sun.sunset - timedelta(hours=3), kind="high", height_ft=3.0
        ),
        TidePrediction(time=sun.sunset + timedelta(hours=3), kind="low", height_ft=0.2),
    ]
    surf = best_window(sun, tides[:1], quiet, tz_name="America/New_York")
    bridge = best_window(
        sun,
        tides[:1],
        quiet,
        tz_name="America/New_York",
        style="bridge",
        all_tides=tides,
    )
    # The surf wants the turn at dawn; a bridge the tide running at dusk.
    assert surf is not None and surf.reasons[0] == "Dawn, low light"
    assert bridge is not None and bridge.reasons[0] == "Dusk, low light"
    assert "outgoing tide running" in bridge.reasons

    # A calm dawn and a 20 kt dusk: a kayak skips dusk outright.
    zone_hours = {6: 4.0, 7: 4.0, 8: 4.0, 16: 20.0, 17: 20.0, 18: 20.0}
    kayak = best_window(
        sun,
        [],
        quiet,
        tz_name="America/New_York",
        style="kayak",
        hourly_wind=zone_hours,
        not_before=rise + timedelta(hours=2),
    )
    assert kayak is None
    kayak = best_window(
        sun,
        [],
        quiet,
        tz_name="America/New_York",
        style="kayak",
        hourly_wind=zone_hours,
    )
    assert kayak is not None and kayak.reasons == ["Dawn, low light", "light wind"]


def test_a_forecast_issued_before_midnight_starts_today_not_last_night() -> None:
    """At 2 AM the latest zone forecast can still open with last night's
    "Tonight": its "Tue" is today (Tuesday), not tomorrow."""
    days = [
        MarineDay(label="Tonight", wind_low_kt=20, wind_high_kt=25),
        MarineDay(label="Tue", wind_low_kt=5, wind_high_kt=10),
        MarineDay(label="Wed", wind_low_kt=10, wind_high_kt=15),
    ]
    out = build_day_outlook(
        days,
        # 2 AM Tuesday Nov 17 in New York.
        now=datetime(2026, 11, 17, 7, tzinfo=UTC),
        tz_name="America/New_York",
        lat=34.2,
        lng=-77.8,
        coast="east",
        water_temperature=None,
        tide_predictions=[],
    )
    assert [str(day.date) for day in out] == ["2026-11-17", "2026-11-18"]
    assert [day.label for day in out] == ["Today", "Tomorrow"]
    assert [day.wind_range_kt for day in out] == [(5, 10), (10, 15)]


def test_best_window_has_no_dawn_or_dusk_in_polar_night() -> None:
    from datetime import timedelta

    from app.domain.outlook import best_window
    from app.providers.astronomy import (
        MoonPhaseName,
        SolunarRating,
        SolunarTimes,
        SunTimes,
    )

    noon = datetime(2026, 12, 8, 22, 0, tzinfo=UTC)
    quiet = SolunarTimes(
        major_periods=[],
        minor_periods=[],
        moon_phase=MoonPhaseName.FULL,
        illumination_pct=99,
        rating=SolunarRating.GOOD,
    )
    turn = [TidePrediction(time=noon + timedelta(minutes=10), kind="low", height_ft=0)]
    for polar in ("night", "day"):
        sun = SunTimes(sunrise=noon, sunset=noon, polar=polar)  # type: ignore[arg-type]
        assert best_window(sun, turn, quiet, tz_name="America/Anchorage") is None

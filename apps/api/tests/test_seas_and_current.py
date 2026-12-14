"""Steep seas for boats and kayaks, and wind against the tidal current."""

from __future__ import annotations

from datetime import UTC, date, datetime

from app.domain.outlook import wind_against_current_spans
from app.domain.scoring import score_conditions
from app.providers.currents import CurrentEvent
from app.providers.nws import parse_marine_zone_days


def _steep(style: str, swell: list[tuple[float, int]]) -> list[str]:
    score = score_conditions((10, 15), (3, 5), swell=swell, style=style)
    return [f.description for f in score.factors if f.description.startswith("Steep")]


def test_short_steep_seas_cost_boats_and_kayaks_but_not_the_beach() -> None:
    assert _steep("inshore", [(4.0, 5)]) == [
        "Steep seas (4 ft at 5 s): close together, a rougher ride than the height says"
    ]
    assert _steep("kayak", [(4.0, 5)])
    # The same height at a long period rolls under a boat.
    assert _steep("inshore", [(4.0, 10)]) == []
    # Big long swell isn't "close together".
    assert _steep("inshore", [(13.0, 11)]) == []
    # From the beach, surf is scored its own way.
    assert _steep("surf", [(4.0, 5)]) == []
    assert _steep("pier", [(4.0, 5)]) == []


def test_every_marine_day_keeps_its_wave_detail() -> None:
    periods = [
        {
            "name": "Tonight",
            "detailedForecast": "S winds 10 kt. Seas 3 to 4 ft. Wave Detail: S 4 ft at 5 seconds.",
        },
        {
            "name": "Mon",
            "detailedForecast": "SW winds 15 kt. Seas 4 ft. Wave Detail: SE 3 ft at 9 seconds and S 4 ft at 6 seconds.",
        },
        {
            "name": "Mon Night",
            "detailedForecast": "Seas 4 to 5 ft. Wave Detail: SE 5 ft at 9 seconds.",
        },
    ]
    days = parse_marine_zone_days(periods)
    assert [(c.height_ft, c.period_s) for c in days[0].swell] == [(4.0, 5)]
    # The day and night's trains together, each once at its biggest.
    assert [(c.direction, c.height_ft, c.period_s) for c in days[1].swell] == [
        ("SE", 5.0, 9),
        ("S", 4.0, 6),
    ]


def _event(hour: int, kind: str, speed: float, direction: int | None) -> CurrentEvent:
    return CurrentEvent(
        time=datetime(2026, 6, 1, hour, tzinfo=UTC),
        kind=kind,  # type: ignore[arg-type]
        speed_kt=speed,
        direction_deg=direction,
    )


def test_wind_against_the_ebb_is_named_for_its_hours() -> None:
    # Ebb runs out to the SE (135) around 10:00; flood in to the NW at 16:00.
    events = [
        _event(7, "slack", 0.0, None),
        _event(10, "ebb", -2.2, 135),
        _event(13, "slack", 0.0, None),
        _event(16, "flood", 1.8, 315),
    ]
    # A 15 kt SE wind all day: against the ebb, with the flood.
    direction = {h: 135.0 for h in range(24)}
    wind = {h: 15.0 for h in range(24)}
    spans = wind_against_current_spans(events, direction, wind, date(2026, 6, 1), "UTC")
    assert len(spans) == 1
    span = spans[0]
    assert span.kind == "ebb" and span.current_kt == 2.2 and span.wind_kt == 15.0
    assert span.start.hour == 9 and span.end.hour == 12
    # Light wind: nothing to stack up.
    light = {h: 6.0 for h in range(24)}
    assert (
        wind_against_current_spans(events, direction, light, date(2026, 6, 1), "UTC")
        == []
    )
    # Wind with the ebb: nothing.
    nw = {h: 315.0 for h in range(24)}
    flood = wind_against_current_spans(events, nw, wind, date(2026, 6, 1), "UTC")
    assert [s.kind for s in flood] == ["flood"]
    assert (
        wind_against_current_spans([], direction, wind, date(2026, 6, 1), "UTC") == []
    )


def test_shore_styles_score_the_waves_at_the_beach() -> None:
    from datetime import timedelta

    from app.domain.outlook import near_shore_range

    start = datetime(2026, 6, 1, tzinfo=UTC)
    hourly = [(start + timedelta(hours=h), 2.0 + (h % 3) * 0.4) for h in range(24)]
    shore = near_shore_range(hourly, start, start + timedelta(hours=24))
    assert shore == (2.0, 3.0)
    # A live buoy reading over the forecast raises the top, never lowers it.
    assert near_shore_range(hourly, start, start + timedelta(hours=24), floor=4.0) == (
        2.0,
        4.0,
    )
    # Too few hours: no near-shore range, the seas are used instead.
    assert near_shore_range(hourly[:3], start, start + timedelta(hours=24)) is None
    surf = score_conditions((5, 10), shore, near_shore=True, style="surf")
    assert any(
        f.description == "Light surf (up to 3 ft near shore)" for f in surf.factors
    )


def test_todays_strongest_current_counts_only_what_is_still_to_come() -> None:
    """At 9 PM this afternoon's 2.5 kt ebb is over; tonight's 1.2 kt is
    what a kayak still faces."""
    from zoneinfo import ZoneInfo

    from app.domain.assembly import _max_current_on
    from app.providers.currents import TidalCurrents

    ny = ZoneInfo("America/New_York")
    currents = TidalCurrents(
        station_id="x",
        station_name="Inlet",
        distance_miles=1.0,
        events=[
            CurrentEvent(
                time=datetime(2026, 7, 1, 14, tzinfo=ny), kind="ebb", speed_kt=2.5
            ),
            CurrentEvent(
                time=datetime(2026, 7, 1, 22, tzinfo=ny), kind="flood", speed_kt=1.2
            ),
            # 11 PM in New York is already tomorrow in UTC: still today here.
            CurrentEvent(
                time=datetime(2026, 7, 1, 23, tzinfo=ny), kind="slack", speed_kt=0.0
            ),
        ],
    )
    day = date(2026, 7, 1)
    tz = "America/New_York"
    assert _max_current_on(currents, day, tz) == 2.5
    evening = datetime(2026, 7, 1, 21, tzinfo=ny)
    assert _max_current_on(currents, day, tz, after=evening) == 1.2


def test_todays_top_gust_reads_the_rest_of_today() -> None:
    """A calm buoy at noon doesn't hide a gusty afternoon; tomorrow's
    gale isn't today's."""
    from zoneinfo import ZoneInfo

    from app.domain.assembly import _todays_top_gust
    from app.providers.nws import HourlyValue, PointWeather

    ny = ZoneInfo("America/New_York")
    weather = PointWeather(
        hourly_gust_kt=[
            HourlyValue(time=datetime(2026, 7, 1, 9, tzinfo=ny), value=35),  # passed
            HourlyValue(time=datetime(2026, 7, 1, 15, tzinfo=ny), value=28),
            HourlyValue(time=datetime(2026, 7, 2, 8, tzinfo=ny), value=45),  # tomorrow
        ]
    )
    noon = datetime(2026, 7, 1, 12, tzinfo=ny)
    tz = "America/New_York"
    assert _todays_top_gust(weather, 12, noon, tz) == 28
    assert _todays_top_gust(weather, 31, noon, tz) == 31  # never under the buoy
    assert _todays_top_gust(None, None, noon, tz) is None


def test_storms_are_graded_and_named_for_the_rest_of_today() -> None:
    """An evening storm chance is the evening's; a morning one that passed
    stops counting; tomorrow's isn't today's."""
    from zoneinfo import ZoneInfo

    from app.domain.assembly import _storms_rest_of_today
    from app.providers.nws import HourlyValue, PointWeather

    ny = ZoneInfo("America/New_York")
    tz = "America/New_York"

    def weather(*hours: tuple[int, int, float]) -> PointWeather:
        return PointWeather(
            hourly_thunder=[
                HourlyValue(time=datetime(2026, 7, day, hour, tzinfo=ny), value=pct)
                for day, hour, pct in hours
            ]
        )

    noon = datetime(2026, 7, 1, 12, tzinfo=ny)
    evening = weather(
        (1, 9, 70), (1, 13, 5), (1, 19, 40), (1, 20, 54), (1, 22, 30), (2, 9, 80)
    )
    assert _storms_rest_of_today(evening, noon, tz) == (
        "chance",
        "7 PM–9 PM, 10 PM–11 PM",
    )
    likely = weather((1, 15, 60), (1, 16, 30))
    assert _storms_rest_of_today(likely, noon, tz) == ("likely", "3 PM–4 PM")
    gap = weather((1, 14, 40), (1, 15, 40), (1, 16, 10), (1, 17, 30))
    assert _storms_rest_of_today(gap, noon, tz) == ("chance", "2 PM–4 PM, 5 PM–6 PM")
    assert _storms_rest_of_today(weather((1, 9, 80), (1, 14, 5)), noon, tz) == (
        None,
        None,
    )
    assert _storms_rest_of_today(PointWeather(), noon, tz) is None


def test_storm_hours_name_the_score_line() -> None:
    result = score_conditions(
        (5, 10), (1, 2), storms=True, storm_chance="likely", storm_hours="3 PM–4 PM"
    )
    assert any(
        f.description == "Thunderstorms likely 3 PM–4 PM" for f in result.factors
    )

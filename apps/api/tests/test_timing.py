"""Characterization tests for app.domain.timing.build_hourly_outlook."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.domain.timing import (
    ActivityTag,
    FeedingBand,
    HourlyOutlook,
    SunEvent,
    TideEvent,
    build_hourly_outlook,
)
from app.providers.astronomy import (
    MoonPhaseName,
    SolunarPeriod,
    SolunarRating,
    SolunarTimes,
    SunTimes,
)
from app.providers.noaa_coops import TidePrediction

_TZ_NAME = "America/New_York"
_TZ = ZoneInfo(_TZ_NAME)
_TODAY = datetime(2024, 7, 15, tzinfo=_TZ).date()
_NOW = datetime(2024, 7, 15, 12, 0, tzinfo=UTC)


def _local(hour: int, minute: int = 0) -> datetime:
    return datetime(_TODAY.year, _TODAY.month, _TODAY.day, hour, minute, tzinfo=_TZ)


def _sun_times(sunrise_hour: int = 6, sunset_hour: int = 20) -> SunTimes:
    return SunTimes(sunrise=_local(sunrise_hour), sunset=_local(sunset_hour))


def _solunar(
    *,
    major_periods: list[SolunarPeriod] | None = None,
    minor_periods: list[SolunarPeriod] | None = None,
    illumination_pct: float = 30.0,
) -> SolunarTimes:
    return SolunarTimes(
        major_periods=major_periods or [],
        minor_periods=minor_periods or [],
        moon_phase=MoonPhaseName.FIRST_QUARTER,
        illumination_pct=illumination_pct,
        rating=SolunarRating.GOOD,
    )


def _outlook(
    *,
    sun_times: SunTimes | None = None,
    solunar: SolunarTimes | None = None,
    tide_predictions: list[TidePrediction] | None = None,
    wind_range: tuple[float, float] | None = None,
    now: datetime = _NOW,
) -> HourlyOutlook:
    return build_hourly_outlook(
        sun_times=sun_times or _sun_times(),
        solunar=solunar or _solunar(),
        tide_predictions=tide_predictions,
        wind_range=wind_range,
        now=now,
        tz_name=_TZ_NAME,
    )


class TestShape:
    def test_returns_24_hours_in_order(self) -> None:
        outlook = _outlook()
        assert [h.hour for h in outlook.hours] == list(range(24))

    def test_every_level_in_0_100(self) -> None:
        outlook = _outlook()
        assert all(0 <= h.level <= 100 for h in outlook.hours)

    def test_tag_matches_level_thresholds(self) -> None:
        outlook = _outlook()
        for hour in outlook.hours:
            if hour.level >= 75:
                assert hour.tag == ActivityTag.PRIME
            elif hour.level >= 50:
                assert hour.tag == ActivityTag.HIGH
            elif hour.level >= 30:
                assert hour.tag == ActivityTag.MED
            else:
                assert hour.tag == ActivityTag.LOW

    def test_no_tides_or_wind_does_not_crash(self) -> None:
        outlook = _outlook(tide_predictions=None, wind_range=None)
        assert len(outlook.hours) == 24
        assert all(h.tide_event is None for h in outlook.hours)


class TestIsNowAndPeak:
    def test_is_now_marks_exactly_the_current_local_hour(self) -> None:
        now = _local(9, 30).astimezone(UTC)
        outlook = _outlook(now=now)
        now_hours = [h.hour for h in outlook.hours if h.is_now]
        assert now_hours == [9]

    def test_peak_only_set_on_max_level_hours_at_or_above_50(self) -> None:
        outlook = _outlook()
        levels = [h.level for h in outlook.hours]
        peak_level = max(levels)
        for hour in outlook.hours:
            expected = hour.level == peak_level and peak_level >= 50
            assert hour.peak == expected


class TestDawnDusk:
    def test_sunrise_hour_tagged_as_sun_event(self) -> None:
        outlook = _outlook(sun_times=_sun_times(sunrise_hour=6, sunset_hour=20))
        assert outlook.hours[6].sun_event == SunEvent.SUNRISE
        assert outlook.hours[20].sun_event == SunEvent.SUNSET

    def test_dawn_boosts_activity_relative_to_an_unboosted_hour(self) -> None:
        outlook = _outlook(sun_times=_sun_times(sunrise_hour=6, sunset_hour=20))
        by_hour = {h.hour: h for h in outlook.hours}
        # Hour 13 sits far from dawn, dusk, and (in this fixture) any
        # solunar/tide overlay, so it isolates the unboosted baseline.
        assert by_hour[6].level > by_hour[13].level
        assert "Dawn" in by_hour[6].reasons

    def test_dusk_boosts_activity_relative_to_an_unboosted_hour(self) -> None:
        outlook = _outlook(sun_times=_sun_times(sunrise_hour=6, sunset_hour=20))
        by_hour = {h.hour: h for h in outlook.hours}
        assert by_hour[20].level > by_hour[13].level
        assert "Dusk" in by_hour[20].reasons


class TestSolunar:
    def test_major_period_sets_feeding_band_and_reason(self) -> None:
        outlook = _outlook(
            solunar=_solunar(
                major_periods=[SolunarPeriod(start=_local(10), end=_local(12))]
            )
        )
        by_hour = {h.hour: h for h in outlook.hours}
        for h in (10, 11, 12):
            assert by_hour[h].feeding == FeedingBand.MAJOR
            assert "Major solunar" in by_hour[h].reasons

    def test_minor_period_does_not_downgrade_an_overlapping_major_period(self) -> None:
        outlook = _outlook(
            solunar=_solunar(
                major_periods=[SolunarPeriod(start=_local(10), end=_local(12))],
                minor_periods=[SolunarPeriod(start=_local(11), end=_local(13))],
            )
        )
        by_hour = {h.hour: h for h in outlook.hours}
        assert by_hour[11].feeding == FeedingBand.MAJOR
        assert by_hour[13].feeding == FeedingBand.MINOR

    def test_reasons_are_deduplicated(self) -> None:
        outlook = _outlook(
            solunar=_solunar(
                major_periods=[
                    SolunarPeriod(start=_local(10), end=_local(11)),
                    SolunarPeriod(start=_local(10), end=_local(11)),
                ]
            )
        )
        by_hour = {h.hour: h for h in outlook.hours}
        assert by_hour[10].reasons.count("Major solunar") == 1

    def test_bright_moon_boosts_night_hours(self) -> None:
        dim = _outlook(solunar=_solunar(illumination_pct=30.0))
        bright = _outlook(solunar=_solunar(illumination_pct=90.0))
        by_hour_dim = {h.hour: h for h in dim.hours}
        by_hour_bright = {h.hour: h for h in bright.hours}
        assert by_hour_bright[1].level > by_hour_dim[1].level


class TestTides:
    def test_high_tide_hour_recorded_with_time_and_reason(self) -> None:
        prediction = TidePrediction(time=_local(14), kind="high", height_ft=3.2)
        outlook = _outlook(tide_predictions=[prediction])
        hour = outlook.hours[14]
        assert hour.tide_event == TideEvent.HIGH
        assert hour.tide_time == prediction.time
        assert "High tide" in hour.reasons

    def test_low_tide_boosts_less_than_high_tide(self) -> None:
        high = _outlook(
            tide_predictions=[
                TidePrediction(time=_local(14), kind="high", height_ft=3.2)
            ]
        )
        low = _outlook(
            tide_predictions=[
                TidePrediction(time=_local(14), kind="low", height_ft=0.4)
            ]
        )
        assert high.hours[14].level > low.hours[14].level

    def test_tide_prediction_on_a_different_day_is_ignored(self) -> None:
        tomorrow = _local(14) + timedelta(days=1)
        outlook = _outlook(
            tide_predictions=[TidePrediction(time=tomorrow, kind="high", height_ft=3.2)]
        )
        assert all(h.tide_event is None for h in outlook.hours)


class TestWind:
    def test_strong_wind_lowers_levels_relative_to_no_wind_data(self) -> None:
        calm = _outlook(wind_range=None)
        windy = _outlook(wind_range=(30.0, 35.0))
        for calm_hour, windy_hour in zip(calm.hours, windy.hours, strict=True):
            assert windy_hour.level <= calm_hour.level
        assert any(
            w.level < c.level for c, w in zip(calm.hours, windy.hours, strict=True)
        )

    def test_light_wind_matches_no_wind_data(self) -> None:
        calm = _outlook(wind_range=None)
        light = _outlook(wind_range=(2.0, 5.0))
        assert [h.level for h in calm.hours] == [h.level for h in light.hours]


def test_hour_in_period_handles_midnight_wrap() -> None:
    from app.domain.timing import _hour_in_period

    late = SolunarPeriod(start=_local(22, 30), end=_local(23, 59))
    assert _hour_in_period(_TODAY, 23, _TZ, late)
    assert not _hour_in_period(_TODAY, 12, _TZ, late)
    noon = SolunarPeriod(start=_local(10, 30), end=_local(12, 30))
    assert _hour_in_period(_TODAY, 11, _TZ, noon)
    assert not _hour_in_period(_TODAY, 13, _TZ, noon)
    # A period that wraps past midnight covers the hours it really spans.
    overnight = SolunarPeriod(
        start=_local(22, 30) - timedelta(days=1), end=_local(0, 30)
    )
    assert _hour_in_period(_TODAY, 0, _TZ, overnight)
    assert not _hour_in_period(_TODAY, 23, _TZ, overnight)


class TestStyles:
    """Each way of fishing reads the same day its own way."""

    def _tides(self) -> list[TidePrediction]:
        # Low at 8 AM, high at 2 PM: the incoming runs hardest around 11.
        return [
            TidePrediction(time=_local(8), kind="low", height_ft=0.2),
            TidePrediction(time=_local(14), kind="high", height_ft=3.2),
        ]

    def test_every_style_has_24_hours_and_surf_matches_the_headline(self) -> None:
        outlook = _outlook(tide_predictions=self._tides())
        assert set(outlook.styles) == {
            "surf",
            "wade",
            "pier",
            "bridge",
            "dock",
            "jetty",
            "kayak",
            "inshore",
            "offshore",
        }
        assert all(len(hours) == 24 for hours in outlook.styles.values())
        assert [h.level for h in outlook.styles["surf"]] == [
            h.level for h in outlook.hours
        ]

    def test_a_bridge_wants_the_tide_running_not_slack(self) -> None:
        outlook = _outlook(tide_predictions=self._tides())
        bridge = outlook.styles["bridge"]
        surf = outlook.styles["surf"]
        # Mid-tide (10:30-11:30) beats the slack high for a bridge...
        assert bridge[10].level > bridge[14].level
        assert "Incoming tide running" in bridge[10].reasons
        # ...while the surf timeline still peaks around the turn.
        assert surf[14].level > surf[10].level
        assert not any("running" in r for h in surf for r in h.reasons)

    def test_dark_hours_count_against_a_kayak_but_not_a_pier(self) -> None:
        # Sunset 8 PM: 9 and 10 PM are dark before the usual night hours.
        outlook = _outlook()
        kayak = outlook.styles["kayak"]
        pier = outlook.styles["pier"]
        surf = outlook.styles["surf"]
        assert "After dark" in kayak[22].reasons
        assert kayak[22].level < surf[22].level
        assert pier[1].level > surf[1].level

    def test_each_hours_wind_is_weighed_against_the_styles_limits(self) -> None:
        # A calm morning, an 18 kt afternoon sea breeze.
        wind = {h: (6.0 if h < 12 else 18.0) for h in range(24)}
        outlook = build_hourly_outlook(
            sun_times=_sun_times(),
            solunar=_solunar(),
            tide_predictions=None,
            wind_range=(6.0, 18.0),
            now=_NOW,
            tz_name=_TZ_NAME,
            hourly_wind=wind,
        )
        kayak = outlook.styles["kayak"]
        offshore = outlook.styles["offshore"]
        # Dusk (8 PM) and dawn score alike without wind; 18 kt is past a
        # kayak's limits, only a little sporty for an offshore boat.
        assert "Wind 18 kt" in kayak[20].reasons
        assert kayak[20].level < kayak[6].level
        assert kayak[20].level < offshore[20].level
        assert offshore[20].level >= 0.8 * offshore[6].level


def test_hourly_wind_for_day_maps_land_wind_onto_the_marine_range() -> None:
    from app.domain.timing import hourly_wind_for_day

    winds = [(_local(h), 3.0 if h < 12 else 8.0) for h in range(24)]
    # A near-calm town beside a 20-30 kt sound: the shape stays (calmer
    # morning, windier afternoon), the numbers are the water's.
    hours = hourly_wind_for_day(winds, _TODAY, _TZ_NAME, (20.0, 30.0))
    assert hours[6] == 20.0 and hours[15] == 30.0
    # No marine range: the land forecast as it is.
    assert hourly_wind_for_day(winds, _TODAY, _TZ_NAME)[15] == 8.0
    # A flat land forecast: the middle of the marine range.
    flat = [(_local(h), 5.0) for h in range(24)]
    assert hourly_wind_for_day(flat, _TODAY, _TZ_NAME, (10.0, 20.0))[9] == 15.0
    assert hourly_wind_for_day(winds, _TODAY.replace(day=16), _TZ_NAME) == {}


def test_periods_and_tides_across_midnight_land_on_the_right_hours() -> None:
    from datetime import date

    def at(day: date, hour: int, minute: int = 0) -> datetime:
        return datetime(day.year, day.month, day.day, hour, minute, tzinfo=_TZ)

    yesterday = _TODAY - timedelta(days=1)
    tomorrow = _TODAY + timedelta(days=1)
    solunar = _solunar(
        major_periods=[
            # Last night 11 PM to 1 AM: this morning's 12 and 1 AM only.
            SolunarPeriod(start=at(yesterday, 23), end=at(_TODAY, 1)),
            # Tonight 11:30 PM into tomorrow: no hour of today starts in it.
            SolunarPeriod(start=at(_TODAY, 23, 30), end=at(tomorrow, 1, 30)),
        ]
    )
    late_high = TidePrediction(time=at(_TODAY, 23, 40), kind="high", height_ft=3.0)
    outlook = _outlook(solunar=solunar, tide_predictions=[late_high])
    major = [h.hour for h in outlook.hours if h.feeding == FeedingBand.MAJOR]
    assert major == [0, 1]
    # An 11:40 PM high tide is tonight's, not this morning's midnight.
    assert outlook.hours[23].tide_event == TideEvent.HIGH
    assert outlook.hours[0].tide_event is None


@pytest.mark.parametrize(
    ("phase", "name"),
    [
        (0.02, "New Moon"),
        (0.15, "Waxing Crescent"),
        (0.24, "First Quarter"),
        (0.29, "Waxing Gibbous"),  # 69% lit: no longer a quarter
        (0.5, "Full Moon"),
        (0.71, "Waning Gibbous"),
        (0.76, "Last Quarter"),
        (0.79, "Waning Crescent"),  # 31% lit
    ],
)
def test_moon_phase_names_centre_on_the_real_phases(phase: float, name: str) -> None:
    from app.providers.astronomy import _moon_phase_name_and_rating

    assert _moon_phase_name_and_rating(phase)[0].value == name


def test_polar_night_and_midnight_sun_have_no_dawn_or_dusk() -> None:
    """Far-north Alaska: in polar night the sun never rises, under the
    midnight sun it never sets. The placeholder times mean nothing, so no
    hour is a dawn or dusk bite, no sun event is drawn, and in polar night
    the whole day is dark for the styles that care."""
    noon = _sun_times(12, 12)
    for polar in ("night", "day"):
        sun = noon.model_copy(update={"polar": polar})
        outlook = _outlook(sun_times=sun)
        assert all(h.sun_event is None for h in outlook.hours)
        reasons = [r for h in outlook.hours for r in h.reasons] + [
            r for hours in outlook.styles.values() for h in hours for r in h.reasons
        ]
        assert "Dawn" not in reasons and "Dusk" not in reasons, polar
    dark = _outlook(sun_times=noon.model_copy(update={"polar": "night"}))
    assert all("After dark" in h.reasons for h in dark.styles["wade"])
    bright = _outlook(sun_times=noon.model_copy(update={"polar": "day"}))
    assert "After dark" not in bright.styles["wade"][12].reasons

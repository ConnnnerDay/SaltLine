"""Notices that change how a day fishes locally without being weather:
a river running high (muddy, fresh water at its mouth) and holiday crowds.

Both come out as alerts shaped like NWS alerts, so they show with the
others at the top of the forecast. River runoff also costs the day a few
points (`app.domain.scoring._HAZARD_ALERTS`: "river running high");
holiday crowds don't change the fishing, only the plan.
"""

from __future__ import annotations

import calendar
from datetime import date, timedelta

from app.domain.regional import RiverMouth
from app.providers.nws import WeatherAlert
from app.providers.usgs import RiverFlow

# How far above the day's median flow counts as high: the 75th
# percentile alone is too low a bar on flashy rivers.
_HIGH_TIMES_NORMAL = 2.0
_VERY_HIGH_TIMES_NORMAL = 4.0

_RUNOFF_ADVICE = (
    "Runoff brings muddy, fresher water and debris, worst at the mouth and on "
    "the outgoing tide. Fish the incoming tide and cleaner, saltier water away "
    "from the river; reds, trout and snook move off the fresh water. Use "
    "louder lures and brighter or darker colors, or bait with scent."
)


def _part_of_month(day: date) -> str:
    part = "early" if day.day <= 10 else ("mid" if day.day <= 20 else "late")
    return f"{part} {calendar.month_name[day.month]}"


def river_alert(flow: RiverFlow, mouth: RiverMouth, today: date) -> WeatherAlert | None:
    """An alert when the river is running well above its normal for the
    date (over the 75th percentile and at least twice the median), else
    None."""
    times = flow.times_normal
    if flow.cfs <= flow.p75_cfs or times < _HIGH_TIMES_NORMAL:
        return None
    very = times >= _VERY_HIGH_TIMES_NORMAL
    return WeatherAlert(
        event="River running very high" if very else "River running high",
        severity="Moderate" if very else "Minor",
        headline=(
            f"The {mouth.river} is at {flow.cfs:,.0f} cfs, about {times:.1f}× normal "
            f"for {_part_of_month(today)}. Expect murky, fresher water near "
            f"{mouth.mouth}."
        ),
        description=(
            f"{_RUNOFF_ADVICE}\n\nUSGS gauge {flow.gauge} ({flow.site_name.title()}); "
            f"normal is the median flow for this date over the gauge's record "
            f"({flow.median_cfs:,.0f} cfs)."
        ),
        expires=None,
    )


def _nth_weekday(year: int, month: int, weekday: int, n: int) -> date:
    """The *n*th *weekday* (Monday=0) of the month; n=-1 for the last."""
    if n > 0:
        first = date(year, month, 1)
        return first + timedelta(days=(weekday - first.weekday()) % 7 + 7 * (n - 1))
    last = date(year, month, calendar.monthrange(year, month)[1])
    return last - timedelta(days=(last.weekday() - weekday) % 7)


def busy_holiday(day: date) -> str | None:
    """The holiday weekend *day* falls in, for the days the water, ramps
    and piers are busiest: Memorial Day, the Fourth of July and Labor Day
    weekends (Saturday to Monday), and the Fourth itself with the days
    around it."""
    year = day.year
    for name, monday in (
        ("Memorial Day weekend", _nth_weekday(year, 5, 0, -1)),
        ("Labor Day weekend", _nth_weekday(year, 9, 0, 1)),
    ):
        if monday - timedelta(days=2) <= day <= monday:
            return name
    fourth = date(year, 7, 4)
    window = {fourth - timedelta(days=1), fourth, fourth + timedelta(days=1)}
    # A Fourth on a Friday or a Monday makes a long weekend of it.
    if fourth.weekday() == 4:
        window |= {fourth + timedelta(days=2)}
    if fourth.weekday() == 0:
        window |= {fourth - timedelta(days=2)}
    if day in window:
        return "Fourth of July"
    return None


def holiday_alert(day: date) -> WeatherAlert | None:
    name = busy_holiday(day)
    if name is None:
        return None
    return WeatherAlert(
        event=f"Holiday crowds: {name}",
        severity="Minor",
        headline=(
            "Expect packed ramps, piers and beaches, and heavy boat traffic and "
            "wakes. Go at first light, or fish the evening and night."
        ),
        description=(
            "Busy water pushes fish deep or off the shallows by midday. Launch "
            "before sunrise, have a backup spot, and give swimmers and anchored "
            "boats room. Expect a crowded pier rail and plan for parking."
        ),
        expires=None,
    )

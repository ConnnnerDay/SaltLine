"""Tests for app.providers.ndbc.

Fetch tests go through httpx.MockTransport via BoundedHTTPClient — no live
network calls, per docs/R2_CI_BASELINE.md's no-live-provider-dependence
rule for CI.
"""

from __future__ import annotations

from datetime import UTC, datetime

import httpx
import pytest

from app.infra.http_client import BoundedHTTPClient
from app.providers.ndbc import (
    BuoyObservation,
    NdbcDataUnavailableError,
    _deg_to_compass,
    fetch_buoy_observation,
    parse_realtime_text,
)

_HEADER = "#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP"
_UNITS = "#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC"


def _feed(*rows: str) -> str:
    return "\n".join([_HEADER, _UNITS, *rows])


def test_deg_to_compass_cardinal_and_intercardinal() -> None:
    assert _deg_to_compass(0) == "N"
    assert _deg_to_compass(90) == "E"
    assert _deg_to_compass(180) == "S"
    assert _deg_to_compass(270) == "W"
    assert _deg_to_compass(45) == "NE"
    assert _deg_to_compass(360) == "N"  # wraps


def test_parse_realtime_text_full_row() -> None:
    row = "2024 07 15 12 00 230 8.2  10.1  1.3   6  4.2 235 1015.2  24.0  25.1"
    result = parse_realtime_text(_feed(row))

    assert result.wind_speed_kt == round(8.2 * 1.94384, 1)
    assert result.wind_gust_kt == round(10.1 * 1.94384, 1)
    assert result.wind_direction == "SW"
    assert result.wave_height_ft == round(1.3 * 3.28084, 1)
    assert result.pressure_mb == 1015.2


def test_parse_realtime_text_all_missing_markers_raises() -> None:
    row = "2024 07 15 12 00 MM   MM   MM    MM     MM   MM  MM   MM     24.0  25.1"
    with pytest.raises(NdbcDataUnavailableError):
        parse_realtime_text(_feed(row))


def test_parse_realtime_text_partial_missing_markers_leave_only_those_fields_none() -> (
    None
):
    row = "2024 07 15 12 00 MM   MM   MM    1.3    6  4.2 235 1015.2  24.0  25.1"
    result = parse_realtime_text(_feed(row))

    assert result == BuoyObservation(
        wave_height_ft=round(1.3 * 3.28084, 1),
        pressure_mb=1015.2,
        water_temp_f=round(25.1 * 9 / 5 + 32, 1),
        # When it was measured: the row's own time, not the fetch.
        water_temp_at=datetime(2024, 7, 15, 12, 0, tzinfo=UTC),
        observed_at=datetime(2024, 7, 15, 12, 0, tzinfo=UTC),
    )


def test_parse_realtime_text_gust_falls_back_to_speed_when_missing() -> None:
    row = "2024 07 15 12 00 230 8.2  MM    MM     6  4.2 235 MM      24.0  25.1"
    result = parse_realtime_text(_feed(row))

    assert result.wind_speed_kt == round(8.2 * 1.94384, 1)
    assert result.wind_gust_kt == result.wind_speed_kt


def test_parse_realtime_text_missing_column_entirely() -> None:
    header = "#YY  MM DD hh mm WDIR WSPD GST   PRES  ATMP  WTMP"
    units = "#yr  mo dy hr mn degT m/s  m/s    hPa  degC  degC"
    row = "2024 07 15 12 00 230 8.2  10.1 1015.2 24.0  25.1"
    text = f"{header}\n{units}\n{row}"

    result = parse_realtime_text(text)

    assert result.wind_speed_kt is not None
    assert result.wave_height_ft is None  # WVHT column doesn't exist at all


def test_parse_realtime_text_takes_first_usable_row_per_field() -> None:
    rows = [
        "2024 07 15 12 00 MM   MM   MM    1.3    6  4.2 235 1015.2  24.0  25.1",
        "2024 07 15 11 00 230 8.2  10.1  1.5     6  4.2 235 1014.0  24.0  25.1",
    ]
    result = parse_realtime_text(_feed(*rows))

    # Wind comes from the second (older) row since the first row's wind was missing.
    assert result.wind_speed_kt == round(8.2 * 1.94384, 1)
    # Wave and pressure come from the first (most recent) row since both were present.
    assert result.wave_height_ft == round(1.3 * 3.28084, 1)
    assert result.pressure_mb == 1015.2


def test_parse_realtime_text_short_row_is_skipped() -> None:
    rows = [
        "2024 07 15 12 00 MM",  # too few fields, skipped
        "2024 07 15 11 00 230 8.2  10.1  1.3   6  4.2 235 1015.2  24.0  25.1",
    ]
    result = parse_realtime_text(_feed(*rows))

    assert result.wind_speed_kt == round(8.2 * 1.94384, 1)


def test_parse_realtime_text_too_few_lines_raises() -> None:
    with pytest.raises(NdbcDataUnavailableError):
        parse_realtime_text(_HEADER + "\n" + _UNITS)


def test_parse_realtime_text_all_rows_missing_raises() -> None:
    rows = [
        "2024 07 15 12 00 MM   MM   MM    MM     MM   MM  MM   MM     24.0  25.1",
        "2024 07 15 11 00 MM   MM   MM    MM     MM   MM  MM   MM     24.0  25.1",
    ]
    with pytest.raises(NdbcDataUnavailableError):
        parse_realtime_text(_feed(*rows))


@pytest.mark.asyncio
async def test_fetch_buoy_observation_success() -> None:
    row = "2024 07 15 12 00 230 8.2  10.1  1.3   6  4.2 235 1015.2  24.0  25.1"

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://www.ndbc.noaa.gov/data/realtime2/41110.txt"
        return httpx.Response(200, text=_feed(row))

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(transport=transport) as client:
        result = await fetch_buoy_observation(client, "41110")

    assert result.wind_direction == "SW"


def test_stale_rows_are_ignored_when_now_is_given() -> None:
    from datetime import UTC, datetime

    import pytest

    from app.providers.ndbc import NdbcDataUnavailableError, parse_realtime_text

    feed = (
        "#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE\n"
        "#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft\n"
        "2026 10 10 22 08 230  6.0  6.0    MM    MM    MM  MM 1019.3  27.6  26.2  25.3   MM   MM    MM\n"
    )
    # Without a clock (old behavior) the month-old row is read...
    assert parse_realtime_text(feed).pressure_mb == 1019.3
    # ...with one, a month-old buoy counts as unavailable.
    with pytest.raises(NdbcDataUnavailableError):
        parse_realtime_text(feed, now=datetime(2026, 11, 17, 20, tzinfo=UTC))
    fresh = datetime(2026, 10, 10, 23, tzinfo=UTC)
    assert parse_realtime_text(feed, now=fresh).pressure_mb == 1019.3


def test_water_temperature_and_its_change_over_a_day() -> None:
    from datetime import UTC, datetime

    from app.providers.ndbc import NdbcDataUnavailableError, parse_water_temperature

    rows = ["#YY  MM DD hh mm WDIR WTMP", "#yr  mo dy hr mn degT degC"]
    for hours_back in range(30):
        hour = 22 - hours_back
        day = 6 if hour >= 0 else 5
        rows.append(
            f"2026 12 {day:02d} {hour % 24:02d} 00 MM {10.0 + hours_back / 10:.1f}"
        )
    reading = parse_water_temperature(
        "\n".join(rows), now=datetime(2026, 12, 6, 23, tzinfo=UTC)
    )
    assert reading.value_f == 50.0
    # 24 hours earlier it was 12.4 C (54.3 F): cooling.
    assert reading.change_24h_f is not None and reading.change_24h_f < -3
    with pytest.raises(NdbcDataUnavailableError):
        parse_water_temperature("\n".join(rows), now=datetime(2026, 12, 8, tzinfo=UTC))

/** The air temperature right now, from the forecast's weather. The NWS
 * period's own number is the day's high (or the night's low), so it's
 * never "now". A forecast is served from cache for hours: the station's
 * reading counts while it's fresh, then the hourly forecast for this hour. */
export type AirTempWeather = {
  observed_temp?: { station_name: string; value_f: number; at: string } | null
  air_temps?: { time: string; value: number }[] | null
}

const FRESH_MS = 75 * 60_000
const HOUR_MS = 3_600_000

export function airTempNow(
  weather: AirTempWeather | null | undefined,
  nowMs: number,
): { value_f: number; station: string | null } | null {
  const observed = weather?.observed_temp
  if (observed && Math.abs(nowMs - Date.parse(observed.at)) <= FRESH_MS) {
    return { value_f: observed.value_f, station: observed.station_name }
  }
  const hour = weather?.air_temps?.find((entry) => {
    const start = Date.parse(entry.time)
    return start <= nowMs && nowMs < start + HOUR_MS
  })
  return hour ? { value_f: hour.value, station: null } : null
}

/**
 * When to go catch each bait today, from the spot's tide predictions and
 * sun times: fiddlers, worms and ghost shrimp at low tide; cast-net shrimp
 * on the falling tide; mud-minnow traps set at high; squid after dark; a
 * sabiki at first light. Pure, so server components and tests share it.
 */
import type { BaitMethodId } from '@/lib/bait-catching'

export type BaitTiming = 'low' | 'high' | 'falling' | 'rising' | 'dark' | 'light' | 'any'

export const BAIT_TIMING: Record<BaitMethodId, BaitTiming> = {
  sand_fleas: 'falling',
  fiddler_crabs: 'low',
  cast_net_shrimp: 'falling',
  cast_net_baitfish: 'any',
  mud_minnows: 'high',
  grass_shrimp: 'rising',
  blue_crabs: 'any',
  rock_crabs: 'low',
  worms: 'low',
  sand_eels: 'falling',
  shellfish: 'low',
  pinfish_trap: 'any',
  silversides: 'any',
  // Only on posted run nights, which the tides don't tell us.
  grunion: 'any',
  sabiki: 'light',
  oama: 'any',
  opae: 'low',
  squid: 'dark',
  bait_pump: 'low',
}

/** Why that time ("they come out of their burrows on the mud"). */
const WHY: Record<Exclude<BaitTiming, 'any'>, string> = {
  low: 'the flats, mud and rocks are uncovered',
  high: 'set traps at the top of the tide so they fill as it drops',
  falling: 'the falling tide flushes bait out of the creeks and down the beach',
  rising: 'bait moves up into the grass with the rising water',
  dark: 'they come to the lights after dark',
  light: 'bait schools stack up at first light',
}

type Tide = { time: string; kind: 'high' | 'low' }
type Sun = { sunrise: string; sunset: string } | null | undefined

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** "Low tide 2:14 pm", "Falling now until the 2:14 pm low", "After
 * dark (sunset 5:05 pm)": the next good time, or null when the data for
 * it is missing or it's any time. */
export function bestTime(
  id: BaitMethodId,
  { tides, sun, now, timeZone }: { tides: Tide[]; sun: Sun; now: Date; timeZone: string },
): { when: string; why: string; now: boolean } | null {
  const timing = BAIT_TIMING[id]
  if (timing === 'any') return null
  const clock = (iso: string) =>
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone })
      .format(new Date(iso))
      .toLowerCase()
  const day = (iso: string) => {
    const fmt = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(date)
    if (fmt(new Date(iso)) === fmt(now)) return ''
    if (fmt(new Date(iso)) === fmt(new Date(now.getTime() + DAY))) return ' tomorrow'
    return ` ${new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone }).format(new Date(iso))}`
  }
  const at = now.getTime()
  const sorted = [...tides].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
  const nextIndex = sorted.findIndex((tide) => Date.parse(tide.time) > at)
  const why = WHY[timing]

  if (timing === 'low' || timing === 'high') {
    // Within an hour either side counts as now.
    const near = sorted.find((tide) => tide.kind === timing && Math.abs(Date.parse(tide.time) - at) <= HOUR)
    if (near) return { when: `${cap(timing)} tide now (${clock(near.time)})`, why, now: true }
    const next = sorted.find((tide) => tide.kind === timing && Date.parse(tide.time) > at)
    return next ? { when: `${cap(timing)} tide ${clock(next.time)}${day(next.time)}`, why, now: false } : null
  }
  if (timing === 'falling' || timing === 'rising') {
    if (nextIndex === -1) return null
    const ending = timing === 'falling' ? 'low' : 'high'
    const next = sorted[nextIndex]
    // Already going the right way: until the next turn.
    if (next.kind === ending) {
      return { when: `${cap(timing)} now, until the ${clock(next.time)}${day(next.time)} ${ending}`, why, now: true }
    }
    const end = sorted.slice(nextIndex + 1).find((tide) => tide.kind === ending)
    return {
      when: `${cap(timing)} tide from ${clock(next.time)}${day(next.time)}${end ? ` to ${clock(end.time)}${day(end.time)}` : ''}`,
      why,
      now: false,
    }
  }
  if (!sun) return null
  if (timing === 'dark') {
    // The last sunrise, and that day's sunset: dark after it until the
    // next sunrise. (The sun times can be a day old; shift by whole days.)
    const shift = Math.floor((at - Date.parse(sun.sunrise)) / DAY) * DAY
    const sunset = Date.parse(sun.sunset) + shift
    const dark = at > sunset
    return { when: dark ? 'Dark now' : `After dark (sunset ${clock(new Date(sunset).toISOString())})`, why, now: dark }
  }
  // First light: the hour around sunrise. The sun times can be a day old
  // (a forecast cached overnight), so move them to the nearest day.
  const sunrise = Date.parse(sun.sunrise) + Math.round((at - Date.parse(sun.sunrise)) / DAY) * DAY
  const iso = new Date(sunrise).toISOString()
  if (Math.abs(sunrise - at) <= HOUR) return { when: `First light now (sunrise ${clock(iso)})`, why, now: true }
  const next = new Date(sunrise > at ? sunrise : sunrise + DAY).toISOString()
  return { when: `First light, sunrise ${clock(next)}${day(next)}`, why, now: false }
}

function cap(text: string) {
  return text[0].toUpperCase() + text.slice(1)
}

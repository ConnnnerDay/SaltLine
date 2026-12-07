/**
 * When to go catch each bait to actually catch it: a window of time at
 * the spot, from its tide predictions and sun times, not just "low tide".
 *
 * - Things you dig, rake, pump or pick off the rocks (fiddlers, worms,
 *   ghost shrimp, mussels, rock crabs, ʻopae) are gathered from the last
 *   of the falling tide through the first of the rising, around a low,
 *   and only in daylight: a 1 am low tide is no use to anyone.
 * - Sand fleas, sand eels and cast-net shrimp come on the last half of
 *   the falling tide, as the water drains off the beach and out of the
 *   creeks.
 * - Grass shrimp move up into the grass on the first half of the rising.
 * - Mud-minnow traps go in on the rising tide before the high and come
 *   out a few hours after it, before the creek drains.
 * - Baitfish schools and blue crabs move on a running tide, not at slack.
 * - Eel pots go in before dark and come out at first light.
 * - Squid come to the lights in the first hours after dark; a sabiki
 *   fills fastest around first light; ʻoama bite in the morning calm.
 * - Grunion run only on posted nights, which tides alone can't tell.
 *
 * Pure, so server components and tests share it.
 */
import type { BaitMethodId } from '@/lib/bait-catching'

type Timing =
  | { tide: 'low' | 'falling' | 'rising' | 'high' | 'moving'; daylight: boolean }
  | { sun: 'dark' | 'light' | 'day' | 'morning' | 'overnight'; why?: string }
  | { posted: true }

export const BAIT_TIMING: Record<BaitMethodId, Timing> = {
  sand_fleas: { tide: 'falling', daylight: true },
  fiddler_crabs: { tide: 'low', daylight: true },
  cast_net_shrimp: { tide: 'falling', daylight: true },
  cast_net_baitfish: { tide: 'moving', daylight: true },
  mud_minnows: { tide: 'high', daylight: true },
  grass_shrimp: { tide: 'rising', daylight: true },
  blue_crabs: { tide: 'moving', daylight: true },
  rock_crabs: { tide: 'low', daylight: true },
  worms: { tide: 'low', daylight: true },
  eels: { sun: 'overnight' },
  sand_eels: { tide: 'falling', daylight: true },
  shellfish: { tide: 'low', daylight: true },
  pinfish_trap: { sun: 'day' },
  silversides: { sun: 'day' },
  grunion: { posted: true },
  sabiki: { sun: 'light' },
  oama: { sun: 'morning' },
  opae: { tide: 'low', daylight: true },
  squid: { sun: 'dark' },
  bait_pump: { tide: 'low', daylight: true },
  ohiki: { sun: 'dark', why: 'they come down to the waterline after dark' },
  shiner_perch: { sun: 'day', why: 'they school around docks and pilings all day' },
}

/** Why that window works. */
const WHY: Record<string, string> = {
  low: 'the flats, mud and rocks are uncovered from the last of the falling tide to the first of the rising',
  falling: 'the last of the falling tide drains bait off the beach and out of the creeks',
  rising: 'grass shrimp move up into the grass as the water comes back',
  high: 'minnows move up the creek on the rising tide; pull the trap 2–3 hours after the high, before it drains',
  moving: 'schools and crabs move and feed on a running tide, not at slack water',
  dark: 'squid come to the lights in the first few hours after dark',
  light: 'bait schools stack up and bite best around first light',
  day: 'they bite all day; you need light to see the trap and the school',
  morning: 'they bite best in the calm water early, before the wind picks up',
  overnight: 'eels feed at night: set the pot before dark and pull it at first light',
}

type Tide = { time: string; kind: 'high' | 'low' }
type Sun = { sunrise: string; sunset: string } | null | undefined
type Window = { start: number; end: number; note?: string }

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** A window shorter than this in daylight isn't worth the trip. */
const MIN_WINDOW = 45 * MINUTE

/** "Now until 1:00 pm (low tide 12:03 pm)", "Tomorrow 10:30 am–1:00 pm
 * (low tide 12:03 pm)": the next window at this spot that's worth going
 * in, or null when the data for it is missing. */
export function bestTime(
  id: BaitMethodId,
  { tides, sun, now, timeZone }: { tides: Tide[]; sun: Sun; now: Date; timeZone: string },
): { when: string; why: string; now: boolean } | null {
  const timing = BAIT_TIMING[id]
  const clock = (ms: number) =>
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(ms)).toLowerCase()
  const dayKey = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(ms))
  const at = now.getTime()
  const dayName = (ms: number) => {
    if (dayKey(ms) === dayKey(at)) return 'Today'
    if (dayKey(ms) === dayKey(at + DAY)) return 'Tomorrow'
    return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone }).format(new Date(ms))
  }

  if ('posted' in timing) {
    return {
      when: 'Only on posted run nights',
      why: 'check the state’s grunion run schedule; they come ashore just after the night high tides',
      now: false,
    }
  }

  // Daylight on each day around now: the sun times can be a day old (a
  // forecast cached overnight), so shift them by whole days.
  const days: Window[] = sun
    ? Array.from({ length: 16 }, (_, i) => i - 1).map((k) => {
        const shift = (Math.floor((at - Date.parse(sun.sunrise)) / DAY) + k) * DAY
        return { start: Date.parse(sun.sunrise) + shift, end: Date.parse(sun.sunset) + shift }
      })
    : []

  let windows: Window[]
  let key: string
  if ('sun' in timing) {
    if (!sun) return null
    key = timing.sun
    windows = days.map((day) => {
      if (timing.sun === 'dark')
        return { start: day.end + 30 * MINUTE, end: day.end + 4 * HOUR, note: `sunset ${clock(day.end)}` }
      if (timing.sun === 'light')
        return { start: day.start - 30 * MINUTE, end: day.start + 90 * MINUTE, note: `sunrise ${clock(day.start)}` }
      if (timing.sun === 'morning') return { start: day.start, end: day.start + 3 * HOUR }
      if (timing.sun === 'overnight')
        return { start: day.end - 90 * MINUTE, end: day.end, note: `set before sunset, ${clock(day.end)}` }
      return { start: day.start + 30 * MINUTE, end: day.end - 30 * MINUTE }
    })
  } else {
    key = timing.tide
    const sorted = tides
      .map((tide) => ({ at: Date.parse(tide.time), kind: tide.kind }))
      .filter((tide) => !Number.isNaN(tide.at))
      .sort((a, b) => a.at - b.at)
    windows = []
    sorted.forEach((tide, i) => {
      const before = sorted[i - 1]
      const after = sorted[i + 1]
      if (timing.tide === 'low' && tide.kind === 'low') {
        windows.push({ start: tide.at - 90 * MINUTE, end: tide.at + HOUR, note: `low tide ${clock(tide.at)}` })
      }
      if (timing.tide === 'falling' && tide.kind === 'low') {
        const start = Math.max(before?.kind === 'high' ? before.at : -Infinity, tide.at - 3 * HOUR)
        windows.push({ start, end: tide.at, note: `falling to the ${clock(tide.at)} low` })
      }
      if (timing.tide === 'rising' && tide.kind === 'low') {
        const end = Math.min(after?.kind === 'high' ? after.at : Infinity, tide.at + 3 * HOUR)
        windows.push({ start: tide.at, end, note: `rising from the ${clock(tide.at)} low` })
      }
      if (timing.tide === 'high' && tide.kind === 'high') {
        // Set on the rising tide, up to the high (and in daylight).
        const start = Math.max(before?.kind === 'low' ? before.at + HOUR : -Infinity, tide.at - 4 * HOUR)
        windows.push({ start, end: tide.at, note: `set before the ${clock(tide.at)} high` })
      }
      if (timing.tide === 'moving' && after && after.kind !== tide.kind) {
        // A running tide: an hour past one turn to an hour before the next.
        windows.push({
          start: tide.at + HOUR,
          end: after.at - HOUR,
          note: after.kind === 'low' ? 'falling tide' : 'rising tide',
        })
      }
    })
    if (timing.daylight && sun) {
      // Only the part in daylight, and only if enough of it is.
      windows = windows.flatMap((window) =>
        days
          .map((day) => ({ ...window, start: Math.max(window.start, day.start), end: Math.min(window.end, day.end) }))
          .filter((part) => part.end - part.start >= MIN_WINDOW),
      )
    }
  }

  const next = windows
    .filter((window) => window.end - window.start >= MIN_WINDOW && window.end > at + 15 * MINUTE)
    .sort((a, b) => a.start - b.start)[0]
  if (!next) return null
  const note = next.note ? ` (${next.note})` : ''
  const why = ('why' in timing && timing.why) || WHY[key]
  if (next.start <= at) return { when: `Now until ${clock(next.end)}${note}`, why, now: true }
  return { when: `${dayName(next.start)} ${clock(next.start)}–${clock(next.end)}${note}`, why, now: false }
}

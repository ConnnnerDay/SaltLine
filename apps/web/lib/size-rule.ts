/**
 * Reading a state's size limit (apps/api's regulations, written as text
 * like "18 in TL", "Slot 18-27 in total length; one over 27 in allowed",
 * "28 in to less than 31 in", "9.5 in from shore; 11 in from a vessel",
 * "16 in (Jan 1 - May 31); 17.5 in (June 1 - Dec 31)", "No minimum",
 * "N/A — prohibited species") into numbers, so "Can I keep it?" can check
 * a measured fish. Anything we can't read with confidence comes back as
 * `unknown`, and the checker says to look at the state's rules instead of
 * guessing.
 */

export type Measure = 'TL' | 'FL' | 'LJFL' | 'CFL' | 'CL' | 'CW' | 'mantle' | 'other'

export type SizeLimit = {
  kind: 'size'
  min: number
  max: number | null
  /** "28 in to less than 31 in": a 31-inch fish is already over. */
  maxExclusive: boolean
  measure: Measure
  /** Different numbers by area or method: worth a "check your area" line. */
  varies: boolean
  /** "One over 27 in allowed": a fish past the slot may still be the
   * angler's one (or `count`) allowed over this size. */
  over: { size: number; count: number } | null
  /** Which dated period this size is for ("June 1 - Dec 31"), when the
   * rule changes by date. */
  period: string | null
}

export type SizeRule =
  | SizeLimit
  /** Different sizes from shore and from a boat. */
  | { kind: 'choice'; options: { label: string; access: 'shore' | 'boat'; rule: SizeLimit }[] }
  | { kind: 'none' }
  | { kind: 'prohibited' }
  | { kind: 'unknown' }

type RuleText = {
  min_size: string | null
  bag_limit?: string | null
  notes?: string | null
  /** apps/api's read of how this rule is measured (the agency's own
   * definition), when it has one. */
  measure?: string | null
}

const NUM = String.raw`(\d+(?:\.\d+)?)`
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
}
const DATE = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})`
const PERIOD = new RegExp(String.raw`${DATE}\s*[–-]\s*${DATE}`, 'i')

function measureOf(text: string): Measure {
  if (/lower jaw fork|LJFL/i.test(text)) return 'LJFL'
  if (/curved fork/i.test(text)) return 'CFL'
  if (/\bFL\b|fork/i.test(text)) return 'FL'
  if (/\bCW\b|carapace width|across the (?:shell|back)|spike to spike/i.test(text)) return 'CW'
  if (/\bCL\b|carapace length|eye socket/i.test(text)) return 'CL'
  if (/mantle/i.test(text)) return 'mantle'
  if (/\bTL\b|total length/i.test(text) || /^\s*$/.test(text)) return 'TL'
  if (/^\s*\(/.test(text)) return 'TL'
  return 'other'
}

const KNOWN: Measure[] = ['TL', 'FL', 'LJFL', 'CFL', 'CL', 'CW', 'mantle', 'other']

/** "5 3/4 in" -> "5.75 in"; dashes made plain. */
function normalize(text: string): string {
  return text
    .replace(/(\d+)\s+(\d)\/(\d)/g, (_, whole, top, bottom) => String(Number(whole) + Number(top) / Number(bottom)))
    .replace(/[–—]/g, '-')
    .trim()
}

function dayOfYear(month: number, day: number): number {
  return month * 100 + day
}

/** Whether *today* falls in the "Jan 1 - May 31" period in *text*. */
function inPeriod(text: string, today: Date): boolean | null {
  const found = text.match(PERIOD)
  if (!found) return null
  const start = dayOfYear(MONTHS[found[1].toLowerCase().slice(0, 3)], Number(found[2]))
  const end = dayOfYear(MONTHS[found[3].toLowerCase().slice(0, 3)], Number(found[4]))
  const now = dayOfYear(today.getMonth() + 1, today.getDate())
  return start <= end ? now >= start && now <= end : now >= start || now <= end
}

/** One size: "Slot 18-27 in total length; one over 27 in allowed". */
function parseOne(raw: string, measure: Measure | null): SizeLimit | null {
  const text = raw.replace(/^slot\s+/i, '').replace(/^(?:minimum|min\.?)\s+/i, '')
  const match = text.match(
    new RegExp(String.raw`^${NUM}(?:\s*-\s*${NUM})?\s*in\b(?:\s+to\s+less\s+than\s+${NUM}\s*in\b)?(.*)$`, 'i'),
  )
  if (!match) return null
  const [, low, high, below, rest] = match
  const max = below ? Number(below) : high ? Number(high) : null
  let over: SizeLimit['over'] = null
  const oneOver = rest.match(new RegExp(String.raw`\b(one|1|two|2)\s+(?:fish\s+|trophy\s+)?over\s+${NUM}\s*in\b`, 'i'))
  const noMoreThan = rest.match(new RegExp(String.raw`no more than (\d+) over ${NUM}\s*in`, 'i'))
  if (max !== null && oneOver && !/\bnone over\b/i.test(rest)) {
    over = { size: Number(oneOver[2]), count: /two|2/i.test(oneOver[1]) ? 2 : 1 }
  } else if (max !== null && noMoreThan) {
    over = { size: Number(noMoreThan[2]), count: Number(noMoreThan[1]) }
  }
  // Any other length in the text (another area's size, a fillet length)
  // means this number isn't the whole story.
  const otherSizes = (rest.match(/\d+(?:\.\d+)?\s*in\b/gi) ?? []).filter((size) => {
    const value = Number.parseFloat(size)
    // The slot's own top ("none over 27 in") and a one-over allowance
    // ("only one fish over 21 in") restate the rule; they aren't another.
    return value !== max && value !== Number(oneOver?.[2]) && value !== Number(noMoreThan?.[2])
  })
  return {
    kind: 'size',
    min: Number(low),
    max,
    maxExclusive: Boolean(below),
    measure: measure ?? measureOf(rest),
    varies:
      otherSizes.length > 0 ||
      /varies|\bmost areas\b|\bin (?:Atlantic|Gulf)\b|north of|\bslot limits? may\b|federal|state waters/i.test(rest),
    over,
    period: null,
  }
}

export function parseSizeRule(rule: RuleText, today: Date = new Date()): SizeRule {
  const text = normalize(rule.min_size ?? '')
  const bag = (rule.bag_limit ?? '').trim()
  const measure = rule.measure && (KNOWN as string[]).includes(rule.measure) ? (rule.measure as Measure) : null
  // A tag lets you keep one ("0 (tag required to harvest)"), so that's not
  // a "can't keep it"; send the angler to the rules instead.
  if (/tag required/i.test(bag)) return { kind: 'unknown' }
  if (/prohibit|protected|no retention|catch.and.release only/i.test(`${text} ${bag}`) || /^0\b/.test(bag)) {
    // "N/A — prohibited in some states" is about other states, not this one.
    if (!/in some states/i.test(text)) return { kind: 'prohibited' }
    return { kind: 'unknown' }
  }
  if (/^(none|no minimum)/i.test(text)) {
    // "None; no fish over 27 in may be kept": a maximum only.
    const cap = text.match(new RegExp(String.raw`^none[^;]*;\s*(?:no fish over|none over|none)\s+${NUM}\s*in\b(\s+or longer)?`, 'i'))
    if (cap) {
      return {
        kind: 'size', min: 0, max: Number(cap[1]), maxExclusive: Boolean(cap[2]),
        measure: measure ?? 'TL', varies: false, over: null, period: null,
      }
    }
    // "None for mahi; varies for billfish" and friends aren't a clean "no limit".
    return /varies|;|\d/i.test(text.replace(/^none\s*\(group \d shark\)/i, 'none')) ? { kind: 'unknown' } : { kind: 'none' }
  }
  const parts = text.split(/;\s*/)
  // Sizes by date: "16 in (Jan 1 - May 31); 17.5 in (June 1 - Dec 31)".
  if (parts.length > 1 && parts.filter((part) => PERIOD.test(part)).length >= 2) {
    const current = parts.find((part) => PERIOD.test(part) && inPeriod(part, today))
    const parsed = current ? parseOne(current.replace(/\([^)]*\)/, '').trim(), measure) : null
    if (!parsed) return { kind: 'unknown' }
    const period = current!.match(PERIOD)?.[0] ?? null
    // A leftover part ("17 in at Enhanced Opportunity sites") is an exception.
    return { ...parsed, period, varies: parsed.varies || parts.some((part) => !PERIOD.test(part)) }
  }
  // Shore and boat sizes: "9.5 in from shore; 11 in from a vessel".
  if (parts.length === 2 && parts.some((part) => /from shore/i.test(part)) && parts.some((part) => /from an? (?:boat|vessel|private)/i.test(part))) {
    const options = parts.map((part) => ({
      label: /from shore/i.test(part) ? 'From shore' : 'From a boat',
      access: (/from shore/i.test(part) ? 'shore' : 'boat') as 'shore' | 'boat',
      rule: parseOne(part.replace(/\bfrom (?:shore|an? [^;]*)/i, '').trim(), measure),
    }))
    if (options.every((option) => option.rule)) {
      return { kind: 'choice', options: options.map((option) => ({ ...option, rule: option.rule! })) }
    }
    return { kind: 'unknown' }
  }
  const parsed = parseOne(text, measure)
  if (!parsed) return { kind: 'unknown' }
  // A slot stated in the notes: "Slot limit: 18–27 in TL." (only when the
  // note leads with it, so "a slot limit may apply" doesn't count).
  const slot = normalize(rule.notes ?? '').match(new RegExp(String.raw`^Slot limit:\s*${NUM}\s*-\s*${NUM}\s*in`, 'i'))
  if (parsed.max === null && slot && Number(slot[1]) === parsed.min) parsed.max = Number(slot[2])
  if (/varies|;|\bmost areas\b/i.test(rule.notes ?? '')) parsed.varies = true
  return parsed
}

/** How to measure for each kind of length, in a phrase. */
export const MEASURE_HOW: Record<Measure, string> = {
  TL: 'Total length: tip of the closed mouth to the tip of the tail, with the tail lobes pinched together.',
  FL: 'Fork length: tip of the snout to the fork in the tail.',
  LJFL: 'Lower jaw fork length: tip of the lower jaw to the fork in the tail.',
  CFL: 'Curved fork length: along the curve of the body, from the snout to the fork in the tail.',
  CL: 'Carapace length: from the eye socket straight back to the end of the body shell.',
  CW: 'Carapace width: straight across the shell at its widest point, spine tip to spine tip.',
  mantle: 'Mantle length: the body tube, from its tip to its edge by the eyes.',
  other: 'Measure the way your state’s rules describe.',
}

/** The size limit to show in a list or table. When the slot's upper end
 * is only in the notes ("18 in TL" + "Slot limit: 18–27 in TL"), show the
 * whole slot, so the table agrees with "Can I keep it?". */
export function sizeText(rule: RuleText): string | null {
  const parsed = parseSizeRule(rule)
  const text = rule.min_size
  if (parsed.kind !== 'size' || parsed.max === null || !text || /[–-]|less than/i.test(text)) return text
  const measure = text.match(/\bin\b\s*(.*)$/i)?.[1]?.trim() ?? ''
  return `${parsed.min}–${parsed.max} in ${measure} slot`.replace(/\s+/g, ' ')
}

/** "None", "None listed", "No minimum" and the like: no size limit. */
const NO_SIZE = /^(none(\s+(listed|specific))?|no minimum(\s+(harvest\s+)?size)?)\b\s*/i
/** "None", "None listed": no bag limit. */
const NO_BAG = /^none(\s+listed)?$/i

/**
 * A rule's size and bag as phrases that read on their own, for lists
 * that run them together with no labels ("Min 14 in · 5 per day"). A
 * rule with no minimum says "No minimum size" rather than "Min None
 * listed", keeping any note in brackets; a bag of "None" says "No bag
 * limit". Anything else is the rule's own text.
 */
export function sizePhrase(rule: RuleText): string | null {
  const text = rule.min_size?.trim()
  if (!text) return null
  if (NO_SIZE.test(text)) {
    const rest = text.replace(NO_SIZE, '').trim()
    return rest ? `No minimum size ${rest}` : 'No minimum size'
  }
  const sized = sizeText(rule) ?? text
  // A range ("18–27 in") or a cap is a slot, not a minimum.
  return /^\d/.test(sized) && !/slot|[–-]|less than|max/i.test(sized) ? `Min ${sized}` : sized
}

export function bagPhrase(bag: string | null | undefined): string | null {
  const text = bag?.trim()
  if (!text) return null
  return NO_BAG.test(text) ? 'No bag limit' : text
}

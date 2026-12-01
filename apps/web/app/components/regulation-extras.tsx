import type { Preferences } from '@/app/api/preferences/route'
import { splitGear } from '@/lib/regulation-fit'
import { MEASURE_HOW, type Measure } from '@/lib/size-rule'
import { localizeText, type Units } from '@/lib/units'

/** The parts of apps/api's `Regulation` beyond size, bag and season. */
export type RegulationDetail = {
  state: string
  source_url: string | null
  as_of: string
  verified?: boolean
  checked?: string | null
  gear?: string[]
  area?: string | null
  variants?: { label: string; min_size: string | null; bag_limit: string | null; season: string | null }[]
  /** How the size limit is measured ("TL", "FL"...), from the agency's
   * own definition. */
  measure?: string | null
  /** The agency's own words for measuring, when it gives them. */
  measure_how?: string | null
  /** "resident" / "nonresident": these limits are for that kind of angler
   * (their home spot's state decides); absent when one rule fits everyone. */
  residency?: string | null
  /** Permits this rule requires ("needed") and ones that allow more
   * ("unlocks"), each marked held (on file, unexpired) when signed in. */
  permits?: PermitCheck[]
}

export type PermitCheck = {
  id: string
  name: string
  issuer: string
  url: string
  kind: 'needed' | 'unlocks' | string
  text?: string | null
  held?: boolean | null
}

/** Permits this rule involves: what a held one allows, and whether the
 * required ones are on file. */
function PermitLines({ permits, say }: { permits: PermitCheck[]; say: (text: string) => string }) {
  const unlocks = permits.filter((permit) => permit.kind === 'unlocks')
  const needed = permits.filter((permit) => permit.kind === 'needed')
  if (unlocks.length === 0 && needed.length === 0) return null
  return (
    <div className="flex flex-col gap-1">
      {unlocks.map((permit) =>
        permit.held ? (
          <span key={permit.id} className="rounded-md border border-go-border bg-go-bg px-3 py-2 text-text">
            <span className="font-semibold">With your {permit.name} (on file): </span>
            {say(permit.text ?? '')}
          </span>
        ) : (
          <span key={permit.id} className="text-xs text-text-muted">
            <span className="font-semibold text-text">With a {permit.name}: </span>
            {say(permit.text ?? '')}{' '}
            <a href="/preferences#permits" className="font-semibold text-primary underline-offset-2 hover:underline">
              {permit.held === false ? 'Have one? Add it' : 'Sign in to add yours'}
            </a>
          </span>
        ),
      )}
      {needed.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-xs">
          {needed.map((permit) => (
            <li key={permit.id} className={permit.held ? 'text-go-text' : 'text-text-muted'}>
              {permit.held ? '✓ ' : permit.held === false ? '○ ' : ''}
              <span className="font-semibold">{permit.name}</span>
              {permit.held
                ? ': on file'
                : permit.held === false
                  ? ': required here, not on file. '
                  : ': required here. '}
              {!permit.held && (
                <a href={permit.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline-offset-2 hover:underline">
                  Get it from {permit.issuer}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const AGENCY: Record<string, string> = {
  FL: 'FWC', NC: 'NC DMF', SC: 'SCDNR', GA: 'Georgia DNR', TX: 'TPWD', AL: 'ADCNR', MS: 'MDMR', LA: 'LDWF',
  VA: 'VMRC', MD: 'Maryland DNR', DE: 'DNREC', NJ: 'NJ Fish & Wildlife', NY: 'NYSDEC', CT: 'CT DEEP',
  RI: 'RIDEM', MA: 'Mass DMF', NH: 'NH Fish & Game', ME: 'Maine DMR', CA: 'CDFW', OR: 'ODFW', WA: 'WDFW',
  AK: 'ADF&G', HI: 'Hawaii DAR',
}

function checkedOn(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso}T12:00:00Z`),
  )
}

/**
 * What a size-and-bag line can't hold: the part of the state it's for,
 * the gear the law requires (circle hooks, barbless hooks, permits,
 * descending devices), every area's limits when they vary, and whether it
 * was checked against the state's official page or comes from the older
 * snapshot.
 */
export function RegulationExtras({
  regulation,
  units,
  profile,
}: {
  regulation: RegulationDetail
  units: Units
  /** The signed-in angler's profile: their rules come first. */
  profile?: Preferences | null
}) {
  const say = (text: string) => localizeText(text, units)
  const agency = AGENCY[regulation.state] ?? `${regulation.state} official`
  const { yours, others } = splitGear(regulation.gear ?? [], profile)
  const measure = regulation.measure as Measure | null | undefined
  const howToMeasure = regulation.measure_how ?? (measure && measure in MEASURE_HOW ? MEASURE_HOW[measure] : null)
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      {regulation.residency && (
        <span className="text-xs font-semibold text-primary">
          {regulation.residency === 'resident'
            ? `${regulation.state} resident limits (your home spot is in ${regulation.state})`
            : `Nonresident limits: your home spot isn't in ${regulation.state}`}
        </span>
      )}
      {regulation.area && <span className="text-xs font-semibold text-text-muted">For the {regulation.area}</span>}
      {(regulation.variants?.length ?? 0) > 0 && (
        <ul className="flex flex-col gap-1 rounded-md border border-border px-3 py-2">
          <li className="text-xs font-semibold text-text-muted">Varies by area in {regulation.state}:</li>
          {regulation.variants!.map((variant) => (
            <li key={variant.label} className="text-text">
              <span className="font-semibold">{variant.label}: </span>
              {[variant.min_size, variant.bag_limit, variant.season].filter(Boolean).map((part) => say(part!)).join(' · ')}
            </li>
          ))}
        </ul>
      )}
      {(regulation.permits?.length ?? 0) > 0 && <PermitLines permits={regulation.permits!} say={say} />}
      {howToMeasure && (
        <span className="text-xs text-text-muted">
          <span className="font-semibold text-text">How {agency} measures: </span>
          {howToMeasure}
        </span>
      )}
      {yours.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            {profile && others.length > 0 ? 'Required gear and rules for how you fish' : 'Required gear and rules'}
          </span>
          <ul className="list-disc pl-5 text-text">
            {yours.map((rule) => (
              <li key={rule}>{say(rule)}</li>
            ))}
          </ul>
        </div>
      )}
      {others.length > 0 && (
        <details className="text-xs text-text-muted">
          <summary className="cursor-pointer font-semibold">
            {others.length === 1 ? '1 rule' : `${others.length} rules`} for other ways of fishing
          </summary>
          <ul className="mt-1 list-disc pl-5">
            {others.map(({ rule, reason }) => (
              <li key={rule}>
                <span className="font-semibold">{reason}: </span>
                {say(rule)}
              </li>
            ))}
          </ul>
        </details>
      )}
      <span className="text-xs text-text-muted">
        {regulation.verified && regulation.checked
          ? `Checked against ${agency}'s official rules on ${checkedOn(regulation.checked)}. Rules can change by emergency order: confirm before you keep a fish.`
          : `From an older rules snapshot, not yet checked against ${agency}: confirm before you keep a fish.`}
        {regulation.source_url && (
          <>
            {' '}
            <a href={regulation.source_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline-offset-2 hover:underline">
              Official {regulation.state} rules
            </a>
          </>
        )}
      </span>
    </div>
  )
}

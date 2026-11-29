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
export function RegulationExtras({ regulation, units }: { regulation: RegulationDetail; units: Units }) {
  const say = (text: string) => localizeText(text, units)
  const agency = AGENCY[regulation.state] ?? `${regulation.state} official`
  return (
    <div className="flex flex-col gap-1.5 text-sm">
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
      {(regulation.gear?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-0.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">Required gear and rules</span>
          <ul className="list-disc pl-5 text-text">
            {regulation.gear!.map((rule) => (
              <li key={rule}>{say(rule)}</li>
            ))}
          </ul>
        </div>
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

import type { KnotLevel } from '@/lib/rig-fit'

const STYLE: Record<KnotLevel, { label: string; className: string }> = {
  easy: { label: 'Easy', className: 'bg-go-bg text-go-text' },
  moderate: { label: 'Takes practice', className: 'bg-primary-tint text-primary' },
  advanced: { label: 'Advanced', className: 'border border-marginal-border bg-marginal-bg text-marginal-text' },
}

/** How hard a knot is to tie well (rig-fit.ts KNOT_LEVEL). */
export function KnotLevelBadge({ level }: { level: KnotLevel }) {
  const { label, className } = STYLE[level]
  return <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-bold ${className}`}>{label}</span>
}

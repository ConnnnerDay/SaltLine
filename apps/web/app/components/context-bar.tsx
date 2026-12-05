import { cx } from './ui/cx'

/**
 * The one bar under the header that says where you are and what's in it,
 * on every section that has parts:
 *
 * - Forecast: "📍 Wrightsville Beach ▾ | Today · Conditions · Biting · Week"
 * - Spots: "Spots | Saved spots · Find a spot"
 * - You: "You | Account · Fishing profile · Permits & licenses · …"
 *
 * The header (bottom bar on phones) picks the section; this bar moves
 * inside it. It pins under the header while you scroll. Wide screens fit
 * it on one line; phones put the title and actions on a line above the
 * links, or drop the title when the bottom bar already names the section.
 */
export function ContextBar({
  title,
  titleOnPhone = true,
  nav,
  actions,
}: {
  title: React.ReactNode
  /** Off where the phone's bottom bar already names the section. */
  titleOnPhone?: boolean
  nav?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="sticky top-14 z-20 border-b border-border bg-surface/95 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-[96rem] flex-wrap items-center gap-x-3 px-4 sm:flex-nowrap sm:px-6 lg:px-10">
        <div className={cx('order-1 min-h-11 min-w-0 items-center gap-2 sm:flex-none', titleOnPhone ? 'flex flex-1' : 'hidden sm:flex')}>
          {title}
        </div>
        {nav && (
          <>
            <span aria-hidden="true" className="order-2 hidden h-5 w-px shrink-0 bg-border sm:block" />
            <div className="order-4 -ml-3 min-w-0 basis-full sm:order-3 sm:ml-0 sm:flex-1 sm:basis-auto">{nav}</div>
          </>
        )}
        {actions && <div className="order-3 ml-auto flex shrink-0 items-center gap-2 sm:order-4">{actions}</div>}
      </div>
    </div>
  )
}

/** A bar title in plain text ("Spots", "You"). */
export function ContextTitle({ children }: { children: React.ReactNode }) {
  return <span className="truncate text-base font-bold tracking-tight text-text">{children}</span>
}

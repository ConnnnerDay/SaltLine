import { Container } from './ui'

/** A "You" page's title and body, sized for the section's frame
 * (you-nav.tsx): left-aligned beside the sidebar on wide screens. */
export function YouPage({
  title,
  intro,
  wide = false,
  children,
}: {
  title: string
  intro?: React.ReactNode
  /** Room for two columns on wide screens. */
  wide?: boolean
  children: React.ReactNode
}) {
  return (
    <main>
      <Container className="lg:px-0">
        <div className={`flex flex-col gap-6 pb-10 pt-6 sm:pb-14 lg:pt-14 ${wide ? 'max-w-5xl' : 'max-w-2xl'}`}>
          <header>
            <h1 className="text-3xl font-bold text-text sm:text-4xl">{title}</h1>
            {intro && <p className="mt-2 text-text-muted">{intro}</p>}
          </header>
          {children}
        </div>
      </Container>
    </main>
  )
}

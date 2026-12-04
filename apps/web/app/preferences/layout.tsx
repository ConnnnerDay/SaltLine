import { YouShell } from '@/app/components/you-nav'

/** The "You" section's frame (app/components/you-nav.tsx). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <YouShell>{children}</YouShell>
}

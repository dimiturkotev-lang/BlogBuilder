'use client'

/**
 * app/admin/_components/SignOutButton.tsx
 *
 * Phase 6 — Admin sign-out button (client component).
 *
 * Calls supabase.auth.signOut() which removes the session cookie via the
 * custom cookie storage adapter, then redirects to /admin/sign-in.
 *
 * Rendered in app/admin/layout.tsx so it appears on every admin page.
 */

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { supabaseBrowser } from '@/lib/supabase-browser'

export function SignOutButton() {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  function handleSignOut() {
    startTransition(async () => {
      await supabaseBrowser.auth.signOut()
      router.push('/admin/sign-in')
      router.refresh()
    })
  }

  return (
    <button
      onClick={handleSignOut}
      disabled={isPending}
      className="admin-nav__sign-out"
      type="button"
    >
      {isPending ? 'Signing out…' : 'Sign out'}
    </button>
  )
}

'use client'

/**
 * app/admin/sign-in/SignInForm.tsx
 *
 * Phase 6 — Admin sign-in form (client component).
 *
 * Calls supabase.auth.signInWithPassword with the provided credentials.
 * On success the Supabase client writes the session to a cookie (via the
 * custom cookie storage adapter in lib/supabase-browser.ts) and the router
 * navigates to /admin/content-requests. On failure a friendly message is shown.
 *
 * The cookie written here is the same `sb-<project-ref>-auth-token` cookie
 * that `requireAdminSession` server-side verifies on every admin page load.
 */

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { supabaseBrowser } from '@/lib/supabase-browser'

export function SignInForm() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    startTransition(async () => {
      const { error: authError } = await supabaseBrowser.auth.signInWithPassword({
        email: email.trim(),
        password,
      })

      if (authError) {
        // Never expose raw Supabase error codes to the UI
        if (
          authError.message?.toLowerCase().includes('invalid') ||
          authError.message?.toLowerCase().includes('credentials') ||
          authError.message?.toLowerCase().includes('password')
        ) {
          setError('Incorrect email or password. Please try again.')
        } else if (authError.message?.toLowerCase().includes('email not confirmed')) {
          setError('Email address not confirmed. Contact your administrator.')
        } else {
          setError('Sign-in failed. Please try again or contact your administrator.')
        }
        return
      }

      // Session cookie is now written by the custom storage adapter.
      // Navigate to the admin area — the server will verify the cookie.
      router.push('/admin/content-requests')
      router.refresh() // flush Next.js RSC cache so protected pages re-check auth
    })
  }

  return (
    <form onSubmit={handleSubmit} className="si-form" noValidate>
      {error && (
        <div className="si-error" role="alert">
          {error}
        </div>
      )}

      <div className="si-field">
        <label className="si-label" htmlFor="si-email">Email</label>
        <input
          id="si-email"
          className="si-input"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          disabled={isPending}
          placeholder="you@example.com"
        />
      </div>

      <div className="si-field">
        <label className="si-label" htmlFor="si-password">Password</label>
        <input
          id="si-password"
          className="si-input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
          disabled={isPending}
          placeholder="••••••••"
        />
      </div>

      <button type="submit" className="si-btn" disabled={isPending}>
        {isPending ? 'Signing in…' : 'Sign in'}
      </button>

      <style>{`
        .si-form {
          display: flex;
          flex-direction: column;
          gap: 1.1rem;
        }
        .si-error {
          padding: 0.65rem 0.9rem;
          border-radius: 5px;
          background: #fce4ec;
          color: #c62828;
          font-size: 0.875rem;
          font-weight: 500;
        }
        .si-field {
          display: flex;
          flex-direction: column;
          gap: 0.3rem;
        }
        .si-label {
          font-size: 0.78rem;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: #555;
        }
        .si-input {
          width: 100%;
          box-sizing: border-box;
          padding: 0.55rem 0.75rem;
          border: 1px solid var(--shelly-color-border, #d0d0d0);
          border-radius: 5px;
          font-size: 0.95rem;
          font-family: inherit;
          background: #fff;
          color: var(--shelly-color-text, #2d2d2d);
          transition: border-color 0.15s;
        }
        .si-input:focus {
          outline: none;
          border-color: var(--shelly-color-accent, #0066cc);
          box-shadow: 0 0 0 2px rgba(0,102,204,0.12);
        }
        .si-input:disabled { opacity: 0.6; cursor: not-allowed; }
        .si-btn {
          padding: 0.65rem 1.25rem;
          background: var(--shelly-color-primary, #1a1a2e);
          color: #fff;
          border: none;
          border-radius: 5px;
          font-size: 0.95rem;
          font-weight: 600;
          cursor: pointer;
          transition: opacity 0.15s;
          align-self: flex-start;
          min-width: 120px;
        }
        .si-btn:hover:not(:disabled) { opacity: 0.85; }
        .si-btn:disabled { opacity: 0.55; cursor: not-allowed; }
      `}</style>
    </form>
  )
}

/**
 * app/admin/sign-in/page.tsx
 *
 * Phase 6 — Admin sign-in page (React Server Component wrapper).
 *
 * Route: /admin/sign-in
 *
 * This page is intentionally NOT protected by requireAdminSession — it is
 * the unauthenticated entry point. Admin pages redirect here when no valid
 * session cookie is found.
 *
 * After successful sign-in the SignInForm client component redirects to
 * /admin/content-requests. The Supabase session is stored in a cookie by
 * the browser client (lib/supabase-browser.ts) using the same key that
 * requireAdminSession reads server-side.
 *
 * EXTENSION POINTS:
 *   - Add remember-me toggle (extend cookie max-age client-side).
 *   - Add rate-limit UI warning if Supabase returns too_many_requests.
 *   - Replace with @supabase/ssr middleware approach for HttpOnly cookies.
 */

import { SignInForm } from './SignInForm'

export const dynamic = 'force-dynamic'

export default function SignInPage() {
  return (
    <div className="sign-in-page">
      <div className="sign-in-card">
        <div className="sign-in-card__header">
          <h1 className="sign-in-card__title">Admin Sign In</h1>
          <p className="sign-in-card__subtitle">
            Internal access only. Use your Supabase admin account.
          </p>
        </div>

        <SignInForm />
      </div>

      <style>{`
        .sign-in-page {
          min-height: 40vh;
          display: flex;
          align-items: flex-start;
          justify-content: center;
          padding: 3rem 1rem;
        }

        .sign-in-card {
          width: 100%;
          max-width: 400px;
          background: #fff;
          border: 1px solid var(--shelly-color-border, #e0e0e0);
          border-radius: 10px;
          padding: 2rem;
          display: flex;
          flex-direction: column;
          gap: 1.5rem;
          box-shadow: 0 2px 12px rgba(0,0,0,0.06);
        }

        .sign-in-card__header {
          display: flex;
          flex-direction: column;
          gap: 0.3rem;
        }

        .sign-in-card__title {
          margin: 0;
          font-size: 1.25rem;
          font-weight: 700;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .sign-in-card__subtitle {
          margin: 0;
          font-size: 0.8rem;
          color: #999;
        }
      `}</style>
    </div>
  )
}

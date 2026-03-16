import { redirect } from 'next/navigation'

/**
 * app/admin/page.tsx
 *
 * /admin has no content of its own — redirect to the sign-in page.
 * After successful sign-in the SignInForm redirects to /admin/content-requests.
 */
export default function AdminIndexPage() {
  redirect('/admin/sign-in')
}

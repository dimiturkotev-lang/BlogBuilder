/**
 * lib/actions/index.ts
 *
 * Server-side GPT pipeline action entry points for Phase 6 admin integration.
 *
 * These modules are server-only. Import them only from:
 *   - Next.js Server Actions ('use server' files)
 *   - Next.js Route Handlers under an admin-only path
 *   - Other server-only lib modules
 *
 * Never import from client components or public website page code.
 *
 * ─── Phase 6 integration plan ────────────────────────────────────────────────
 *
 * The admin panel will need two server actions per GPT step:
 *
 *   GPT 1 — Research & Brief:
 *     Create a 'use server' action file (e.g. app/admin/actions/trigger-gpt1.ts)
 *     that calls runGpt1ForContentRequest(contentRequestId, session.userId).
 *     Connect it to the "Run GPT 1" button on the content request detail screen.
 *
 *   GPT 2 — Article Writing:
 *     Create a 'use server' action file (e.g. app/admin/actions/trigger-gpt2.ts)
 *     that calls runGpt2ForWriterHandoff(writerHandoffId, session.userId).
 *     Connect it to the "Run GPT 2" button on the handoff detail screen.
 *
 * Both functions return discriminated unions (ok: true | ok: false) that are
 * safe to inspect and forward to the admin UI without exposing internal DB types.
 */

export { runGpt1ForContentRequest } from './gpt1-action'
export type { Gpt1RunResult, Gpt1RunSuccess, Gpt1RunFailure } from './gpt1-action'

export { runGpt2ForWriterHandoff } from './gpt2-action'
export type { Gpt2RunResult, Gpt2RunSuccess, Gpt2RunFailure } from './gpt2-action'

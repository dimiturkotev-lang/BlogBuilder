'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { siteConfig } from '@/lib/site-config'

export interface FinalizePreviewInput {
  versionId: string
  decision: 'approve_and_queue' | 'revision_requested' | 'rejected'
  decisionNotes: string
}

export type FinalizePreviewResult =
  | {
      ok: true
      versionId: string
      draftId: string
      contentRequestId: string
      approval: {
        status: 'approved' | 'revision_requested' | 'rejected'
        createdAt: string
      }
      publishJob: {
        id: string
        status: 'queued' | 'running'
        createdAt: string
        alreadyExisted: boolean
      } | null
    }
  | { ok: false; phase: 'auth' | 'validation' | 'db'; error: string }

type PublishJobActionResult = {
  id: string
  status: 'queued' | 'running'
  createdAt: string
  alreadyExisted: boolean
} | null

interface VersionRow {
  id: string
  article_draft_id: string
}

interface DraftRow {
  id: string
  content_request_id: string
}

interface SiteRow {
  id: string
  default_locale: string | null
}

interface TargetRow {
  id: string
}

interface ExistingQueueRow {
  id: string
  job_status: 'queued' | 'running'
  created_at: string
}

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null
  return createClient(supabaseUrl, serviceKey)
}

export async function finalizePreviewDecision(
  input: FinalizePreviewInput,
): Promise<FinalizePreviewResult> {
  let actorId: string
  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    return { ok: false, phase: 'auth', error: message }
  }

  const versionId = input.versionId?.trim()
  if (!versionId) {
    return { ok: false, phase: 'validation', error: 'Missing version ID.' }
  }

  if (!['approve_and_queue', 'revision_requested', 'rejected'].includes(input.decision)) {
    return { ok: false, phase: 'validation', error: 'Invalid final decision.' }
  }

  const decisionNotes = input.decisionNotes?.trim() ?? ''

  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, phase: 'db', error: 'Missing server environment variables.' }
  }

  const { data: versionRow, error: versionError } = await supabase
    .from('article_versions')
    .select('id, article_draft_id')
    .eq('id', versionId)
    .single<VersionRow>()

  if (versionError || !versionRow) {
    return {
      ok: false,
      phase: 'db',
      error: versionError?.code === 'PGRST116'
        ? 'Article version not found.'
        : `Failed to load article version: ${versionError?.message ?? 'Unknown error.'}`,
    }
  }

  const draftId = versionRow.article_draft_id

  const { data: draftRow, error: draftError } = await supabase
    .from('article_drafts')
    .select('id, content_request_id')
    .eq('id', draftId)
    .single<DraftRow>()

  if (draftError || !draftRow) {
    return {
      ok: false,
      phase: 'db',
      error: `Failed to load parent draft: ${draftError?.message ?? 'Unknown error.'}`,
    }
  }

  const contentRequestId = draftRow.content_request_id
  const nowIso = new Date().toISOString()

  const approvalStatus: 'approved' | 'revision_requested' | 'rejected' =
    input.decision === 'approve_and_queue' ? 'approved' : input.decision

  // Final approval persistence happens here: we append a row to approvals.
  const { error: approvalError } = await supabase
    .from('approvals')
    .insert({
      article_draft_id: draftId,
      article_version_id: versionId,
      approval_stage: 'final',
      approval_status: approvalStatus,
      reviewed_by: actorId,
      decision_notes: decisionNotes || null,
      requested_changes: approvalStatus === 'revision_requested' ? (decisionNotes || null) : null,
      approved_at: approvalStatus === 'approved' ? nowIso : null,
      rejected_at: approvalStatus === 'approved' ? null : nowIso,
    })

  if (approvalError) {
    return {
      ok: false,
      phase: 'db',
      error: `Failed to persist final approval decision: ${approvalError.message}`,
    }
  }

  const nextDraftStatus =
    approvalStatus === 'approved'
      ? 'approved'
      : approvalStatus === 'revision_requested'
        ? 'revision_requested'
        : 'rejected'


  const { error: versionUpdateError } = await supabase
    .from('article_versions')
    .update({ version_status: nextDraftStatus })
    .eq('id', versionId)

  if (versionUpdateError) {
    return {
      ok: false,
      phase: 'db',
      error: `Approval decision saved, but version status update failed: ${versionUpdateError.message}`,
    }
  }

  const { error: draftUpdateError } = await supabase
    .from('article_drafts')
    .update({
      draft_status: nextDraftStatus,
      last_reviewed_at: nowIso,
      last_reviewed_by: actorId,
      revision_reason: approvalStatus === 'revision_requested' ? (decisionNotes || null) : null,
      updated_by: actorId,
      updated_at: nowIso,
    })
    .eq('id', draftId)

  if (draftUpdateError) {
    return {
      ok: false,
      phase: 'db',
      error: `Approval decision saved, but draft status update failed: ${draftUpdateError.message}`,
    }
  }

  let publishJob: PublishJobActionResult = null

  if (approvalStatus === 'approved') {
    const siteResult = await supabase
      .from('sites')
      .select('id, default_locale')
      .eq('domain', siteConfig.domain)
      .single<SiteRow>()

    if (siteResult.error || !siteResult.data) {
      return {
        ok: false,
        phase: 'db',
        error: `Failed to resolve current site for queueing: ${siteResult.error?.message ?? 'Unknown error.'}`,
      }
    }

    const siteId = siteResult.data.id

    let { data: targetRow, error: targetError } = await supabase
      .from('content_request_targets')
      .select('id')
      .eq('content_request_id', contentRequestId)
      .eq('site_id', siteId)
      .maybeSingle<TargetRow>()

    if (targetError) {
      return {
        ok: false,
        phase: 'db',
        error: `Failed to resolve publish target: ${targetError.message}`,
      }
    }

    if (!targetRow) {
      // Backfill missing site target so legacy requests can still queue publish
      // from preview without requiring a separate manual admin step.
      const { data: insertedTargets, error: insertTargetError } = await supabase
        .from('content_request_targets')
        .insert({
          content_request_id: contentRequestId,
          site_id: siteId,
          target_locale: siteResult.data.default_locale ?? null,
          target_status: 'pending',
        })
        .select('id')
        .limit(1)

      if (insertTargetError || !insertedTargets?.[0]) {
        return {
          ok: false,
          phase: 'db',
          error: `Failed to create missing publish target: ${insertTargetError?.message ?? 'Unknown error.'}`,
        }
      }

      targetRow = insertedTargets[0] as TargetRow
    }

    const { data: queuedRows, error: queuedLookupError } = await supabase
      .from('publish_jobs')
      .select('id, job_status, created_at')
      .eq('article_draft_id', draftId)
      .eq('article_version_id', versionId)
      .eq('content_request_target_id', targetRow.id)
      .in('job_status', ['queued', 'running'])
      .order('created_at', { ascending: false })
      .limit(1)

    if (queuedLookupError) {
      return {
        ok: false,
        phase: 'db',
        error: `Failed to check existing publish queue: ${queuedLookupError.message}`,
      }
    }

    const existing = (queuedRows?.[0] ?? null) as ExistingQueueRow | null
    if (existing) {
      publishJob = {
        id: existing.id,
        status: existing.job_status,
        createdAt: existing.created_at,
        alreadyExisted: true,
      }
    } else {
      // Publish job creation happens here. Actual publishing automation will
      // attach to queued publish_jobs rows in a later phase.
      const { data: insertedRows, error: insertJobError } = await supabase
        .from('publish_jobs')
        .insert({
          article_draft_id: draftId,
          article_version_id: versionId,
          content_request_target_id: targetRow.id,
          job_status: 'queued',
          publish_mode: 'immediate',
          queued_at: nowIso,
        })
        .select('id, job_status, created_at')
        .limit(1)

      if (insertJobError || !insertedRows?.[0]) {
        return {
          ok: false,
          phase: 'db',
          error: `Approval saved, but publish queue creation failed: ${insertJobError?.message ?? 'Unknown error.'}`,
        }
      }

      const row = insertedRows[0] as ExistingQueueRow
      publishJob = {
        id: row.id,
        status: row.job_status,
        createdAt: row.created_at,
        alreadyExisted: false,
      }
    }
  }

  revalidatePath(`/admin/article-versions/${versionId}/preview`)
  revalidatePath(`/admin/content-requests/${contentRequestId}`)

  return {
    ok: true,
    versionId,
    draftId,
    contentRequestId,
    approval: {
      status: approvalStatus,
      createdAt: nowIso,
    },
    publishJob,
  }
}

import 'server-only'

import { createClient } from '@supabase/supabase-js'
import type {
  BlockPayload,
  PreviewArticlePayload,
  ResolvedAsset,
  SlotAssignment,
  SlotDefinition,
} from '@shelly/rendering'
import { adaptBodyStructuredToRenderableBlocks } from '@/lib/admin/body-structured-rendering-adapter'
import { loadApprovedTranslationOverlay } from '@/lib/admin/translation-overlay'
import { siteConfig } from '@/lib/site-config'

interface PreviewIssue {
  slotKey: string | null
  issueType:
    | 'no_layout_selected'
    | 'missing_required_asset'
    | 'layout_slots_missing'
    | 'optional_media_slot_empty'
    | 'unmapped_slot_blocks_reassigned'
  issueMessage: string
}

interface PreviewContext {
  versionId: string
  draftId: string
  contentRequestId: string
  contentRequestTitle: string
  versionNumber: number
  versionStatus: string
  draftStatus: string
  title: string
  layoutKey: string | null
  finalApprovalStatus: 'pending' | 'approved' | 'rejected' | 'revision_requested' | null
  finalApprovalAt: string | null
  finalApprovalNotes: string | null
  publishJobId: string | null
  publishJobStatus: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped' | null
  publishJobCreatedAt: string | null
}

export type FinalPreviewFetchResult =
  | {
      ok: true
      context: PreviewContext
      payload: PreviewArticlePayload | null
      issues: PreviewIssue[]
    }
  | {
      ok: false
      error: string
      notFound?: boolean
    }

interface SiteRow {
  id: string
  slug: string
  name: string
  domain: string
  default_locale: string
}

interface LayoutRow {
  id: string
  layout_key: string
  name: string
  schema_version: number
  layout_definition: Record<string, unknown> | null
}

interface LayoutSlotRow {
  slot_key: string
  slot_name: string
  slot_type: 'content' | 'media' | 'mixed'
  is_required: boolean
  display_order: number
  slot_config: Record<string, unknown> | null
}

interface AssetRow {
  id: string
  storage_bucket: string
  storage_path: string
  alt_text: string | null
  caption: string | null
  attribution: string | null
  mime_type: string
  width_px: number | null
  height_px: number | null
}

interface ApprovalRow {
  approval_status: 'pending' | 'approved' | 'rejected' | 'revision_requested'
  decision_notes: string | null
  requested_changes: string | null
  approved_at: string | null
  rejected_at: string | null
  created_at: string
}

interface PublishJobRow {
  id: string
  job_status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped'
  created_at: string
}

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null
  return createClient(supabaseUrl, serviceKey)
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

function resolvePublicUrl(supabase: { storage: { from: (bucket: string) => { getPublicUrl: (path: string) => { data?: { publicUrl?: string } } } } }, asset: AssetRow): string {
  const { data } = supabase.storage
    .from(asset.storage_bucket)
    .getPublicUrl(asset.storage_path)
  return data?.publicUrl ?? ''
}

function resolveSlotOrder(layout: LayoutRow, slots: LayoutSlotRow[]): string[] {
  const definition = layout.layout_definition
  const hint = definition ? definition.slot_display_order_hint : null

  if (Array.isArray(hint)) {
    const keys = hint
      .map((value) => asString(value))
      .filter((value): value is string => value !== null)
    if (keys.length > 0) return keys
  }

  return slots
    .slice()
    .sort((a, b) => a.display_order - b.display_order)
    .map((slot) => slot.slot_key)
}

function buildSlotDefinitions(slots: LayoutSlotRow[]): SlotDefinition[] {
  return slots
    .slice()
    .sort((a, b) => a.display_order - b.display_order)
    .map((slot) => ({
      slot_key: slot.slot_key,
      slot_name: slot.slot_name,
      slot_type: slot.slot_type,
      is_required: slot.is_required,
      display_order: slot.display_order,
      slot_config: slot.slot_config ?? {},
    }))
}

function slotAllowsBlockType(slotDef: SlotDefinition, blockType: BlockPayload['type']): boolean {
  const allowed = slotDef.slot_config?.allowed_block_types

  if (Array.isArray(allowed)) {
    return allowed.some((value) => asString(value) === blockType)
  }

  // Defensive fallback when no explicit allowed list exists in slot_config.
  if (slotDef.slot_type === 'media') return blockType === 'image'
  if (slotDef.slot_type === 'content') return blockType !== 'image'
  return true
}

function remapLegacySlotKey(slotKey: string, slotDefinitions: SlotDefinition[]): string {
  const known = new Set(slotDefinitions.map((slot) => slot.slot_key))
  if (known.has(slotKey)) return slotKey

  // Backward compatibility: older drafts frequently used `main` as the
  // primary content slot. Map it to the active layout's primary body slot.
  if (slotKey === 'main') {
    if (known.has('body')) return 'body'
    if (known.has('comparison_body')) return 'comparison_body'
  }

  return slotKey
}

function hasNarrativeSlots(slotDefinitions: SlotDefinition[]): boolean {
  const keys = new Set(slotDefinitions.map((slot) => slot.slot_key))
  return keys.has('intro') && keys.has('body') && keys.has('conclusion')
}

function blockTextForSectionHeuristics(block: BlockPayload): string {
  const data = asObject(block.data)
  const text = asString(data?.text)
  const html = asString(data?.html)
  if (text) return text.toLowerCase()
  if (!html) return ''
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
}

function distributeLegacyMainNarrativeBlocks(params: {
  blocks: BlockPayload[]
  slotDefinitions: SlotDefinition[]
}): BlockPayload[] {
  const { blocks, slotDefinitions } = params

  if (!hasNarrativeSlots(slotDefinitions)) {
    return blocks
  }

  const hasLegacyMain = blocks.some((block) => block.slot === 'main')
  if (!hasLegacyMain) {
    return blocks
  }

  const hasExplicitNarrativeSlots = blocks.some((block) => block.slot === 'intro' || block.slot === 'conclusion')
  if (hasExplicitNarrativeSlots) {
    return blocks
  }

  let section: 'intro' | 'body' | 'conclusion' = 'intro'

  const mapped = blocks.map((block, idx) => {
    if (block.slot !== 'main') return block

    if (block.type === 'heading') {
      const text = blockTextForSectionHeuristics(block)

      if (/(^|\b)(conclusion|summary|final\s+thought|takeaway|verdict|recommendation)(\b|$)/i.test(text)) {
        section = 'conclusion'
      } else if (/(^|\b)(intro|introduction|overview)(\b|$)/i.test(text)) {
        section = 'intro'
      } else if (section === 'intro' && idx > 0) {
        section = 'body'
      }
    }

    return {
      ...block,
      slot: section,
    }
  })

  const narrativeIndexes = mapped
    .map((block, idx) => ({ block, idx }))
    .filter(({ block }) => block.slot === 'intro' || block.slot === 'body' || block.slot === 'conclusion')

  const hasIntro = narrativeIndexes.some(({ block }) => block.slot === 'intro')
  const hasBody = narrativeIndexes.some(({ block }) => block.slot === 'body')
  const hasConclusion = narrativeIndexes.some(({ block }) => block.slot === 'conclusion')

  if (!hasIntro && narrativeIndexes.length > 0) {
    const first = narrativeIndexes[0]
    mapped[first.idx] = { ...mapped[first.idx], slot: 'intro' }
  }

  if (!hasBody && narrativeIndexes.length > 1) {
    const middle = narrativeIndexes[Math.floor((narrativeIndexes.length - 1) / 2)]
    mapped[middle.idx] = { ...mapped[middle.idx], slot: 'body' }
  }

  if (!hasConclusion && narrativeIndexes.length > 1) {
    const last = narrativeIndexes[narrativeIndexes.length - 1]
    mapped[last.idx] = { ...mapped[last.idx], slot: 'conclusion' }
  }

  return mapped
}

function collectImageAssetIds(blocks: BlockPayload[]): string[] {
  const ids = new Set<string>()

  for (const block of blocks) {
    if (block.type !== 'image') continue
    const data = asObject(block.data)
    const assetId = asString(data?.asset_id)
    if (assetId) ids.add(assetId)
  }

  return Array.from(ids)
}

function normalizeBlockRoot(bodyStructured: unknown): unknown[] {
  if (Array.isArray(bodyStructured)) return bodyStructured
  const root = asObject(bodyStructured)
  if (!root) return []
  if (Array.isArray(root.blocks)) return root.blocks
  if (Array.isArray(root.sections)) return root.sections
  return []
}

function extractSlotAssetSelections(bodyStructured: unknown): Map<string, string> {
  const selectionBySlot = new Map<string, string>()
  const rawBlocks = normalizeBlockRoot(bodyStructured)

  for (const rawBlock of rawBlocks) {
    const block = asObject(rawBlock)
    if (!block) continue
    if (block.type !== 'image') continue

    const slotKey = asString(block.slot)
    if (!slotKey) continue

    const data = asObject(block.data)
    const assetId = asString(data?.asset_id)
    if (!assetId) continue

    // Assigned media assets are persisted in body_structured image blocks.
    selectionBySlot.set(slotKey, assetId)
  }

  return selectionBySlot
}

function buildAssignments(params: {
  versionId: string
  slotDefinitions: SlotDefinition[]
  blocks: BlockPayload[]
  slotAssetSelectionBySlot: Map<string, string>
  assetsById: Map<string, ResolvedAsset>
}): Record<string, SlotAssignment[]> {
  const { versionId, slotDefinitions, blocks, slotAssetSelectionBySlot, assetsById } = params
  const normalizedBlocks = distributeLegacyMainNarrativeBlocks({
    blocks,
    slotDefinitions,
  })

  const bySlot = new Map<string, BlockPayload[]>()
  for (const block of normalizedBlocks) {
    const mappedSlotKey = remapLegacySlotKey(block.slot, slotDefinitions)
    const slotBlocks = bySlot.get(mappedSlotKey) ?? []
    slotBlocks.push({ ...block, slot: mappedSlotKey })
    bySlot.set(mappedSlotKey, slotBlocks)
  }

  const slots: Record<string, SlotAssignment[]> = {}

  for (const slotDef of slotDefinitions) {
    const slotBlocks = (bySlot.get(slotDef.slot_key) ?? [])
      .filter((block) => slotAllowsBlockType(slotDef, block.type))
      .slice()
    slotBlocks.sort((a, b) => a.order - b.order)

    const assignments: SlotAssignment[] = slotBlocks.map((block, idx): SlotAssignment => {
      let asset: ResolvedAsset | null = null
      if (block.type === 'image') {
        const data = asObject(block.data)
        const assetId = asString(data?.asset_id)
        if (assetId) {
          asset = assetsById.get(assetId) ?? null
        }
      }

      return {
        assignment_id: `preview:${versionId}:${slotDef.slot_key}:${idx + 1}`,
        assignment_type: 'block_ref',
        display_order: idx + 1,
        block,
        asset,
        text_override: null,
        assignment_data: {},
      }
    })

    const selectedAssetId = slotAssetSelectionBySlot.get(slotDef.slot_key) ?? null
    const selectedAsset = selectedAssetId ? assetsById.get(selectedAssetId) ?? null : null
    const slotSupportsMedia = slotDef.slot_type === 'media' || slotDef.slot_type === 'mixed'

    if (slotSupportsMedia && selectedAsset && assignments.every((assignment) => assignment.asset?.asset_id !== selectedAsset.asset_id)) {
      // When a slot has a persisted selection but no explicit image block,
      // pass an asset_ref assignment so @shelly/rendering can place media.
      assignments.push({
        assignment_id: `preview:${versionId}:${slotDef.slot_key}:asset_ref`,
        assignment_type: 'asset_ref',
        display_order: assignments.length + 1,
        block: null,
        asset: selectedAsset,
        text_override: null,
        assignment_data: {},
      })
    }

    slots[slotDef.slot_key] = assignments
  }

  // Preserve draft readability: if blocks target slot keys that are not present
  // in the selected layout, append them to a primary content slot so the final
  // read-only preview still contains all draft text.
  const knownSlotKeys = new Set(slotDefinitions.map((slot) => slot.slot_key))
  const unmappedBlocks = normalizedBlocks
    .filter((block) => !knownSlotKeys.has(block.slot))
    .slice()
    .sort((a, b) => a.order - b.order)

  // Keep text readability fallback for unmapped content, but do not inject
  // unmapped image blocks into the primary content slot. Those create
  // confusing duplicate media in final preview (for example after hero assign).
  const unmappedContentBlocks = unmappedBlocks.filter((block) => block.type !== 'image')

  if (unmappedContentBlocks.length > 0) {
    const primaryContentSlot =
      slotDefinitions.find((slot) => slot.slot_key === 'body')
      ?? slotDefinitions.find((slot) => slot.slot_type === 'content' || slot.slot_type === 'mixed')
      ?? slotDefinitions[0]

    const fallbackAssignments = slots[primaryContentSlot.slot_key] ?? []
    let displayOrderBase = fallbackAssignments.length

    for (const block of unmappedContentBlocks) {
      displayOrderBase += 1
      fallbackAssignments.push({
        assignment_id: `preview:${versionId}:${primaryContentSlot.slot_key}:unmapped:${displayOrderBase}`,
        assignment_type: 'block_ref',
        display_order: displayOrderBase,
        block,
        asset: null,
        text_override: null,
        assignment_data: {
          original_slot_key: block.slot,
          reassigned_for_preview: true,
        },
      })
    }

    slots[primaryContentSlot.slot_key] = fallbackAssignments
  }

  return slots
}

function buildReadinessIssues(params: {
  slotDefinitions: SlotDefinition[]
  slots: Record<string, SlotAssignment[]>
  blocks: BlockPayload[]
}): PreviewIssue[] {
  const { slotDefinitions, slots, blocks } = params
  const issues: PreviewIssue[] = []

  for (const slotDef of slotDefinitions) {
    const assignments = slots[slotDef.slot_key] ?? []

    const slotSupportsMedia = slotDef.slot_type === 'media' || slotDef.slot_type === 'mixed'
    if (!slotSupportsMedia) continue

    const hasResolvedAsset = assignments.some((assignment) => assignment.asset !== null)
    if (slotDef.is_required && !hasResolvedAsset) {
      issues.push({
        slotKey: slotDef.slot_key,
        issueType: 'missing_required_asset',
        issueMessage: `Required media slot "${slotDef.slot_key}" has no assigned image asset.`,
      })
      continue
    }

    if (!slotDef.is_required && !hasResolvedAsset) {
      issues.push({
        slotKey: slotDef.slot_key,
        issueType: 'optional_media_slot_empty',
        issueMessage: `Optional media slot "${slotDef.slot_key}" has no assigned image asset.`,
      })
    }
  }

  const knownSlotKeys = new Set(slotDefinitions.map((slot) => slot.slot_key))
  const unmappedReassignedSlotKeys = Array.from(new Set(
    slotsToCheckForUnmapped(blocks, slotDefinitions)
      .filter((block) => {
        const mappedSlotKey = remapLegacySlotKey(block.slot, slotDefinitions)
        return !knownSlotKeys.has(mappedSlotKey) && block.type !== 'image'
      })
      .map((block) => block.slot),
  ))

  if (unmappedReassignedSlotKeys.length > 0) {
    issues.push({
      slotKey: null,
      issueType: 'unmapped_slot_blocks_reassigned',
      issueMessage: `Some draft text blocks used non-layout slots (${unmappedReassignedSlotKeys.join(', ')}). They were shown in the primary content slot for preview completeness.`,
    })
  }

  return issues
}

function slotsToCheckForUnmapped(blocks: BlockPayload[], slotDefinitions: SlotDefinition[]): BlockPayload[] {
  return distributeLegacyMainNarrativeBlocks({
    blocks,
    slotDefinitions,
  })
}

/**
 * Assembles the final admin preview payload for a specific article version.
 * This maps persisted editorial data into the rendering contract consumed by
 * @shelly/rendering. Unlike GPT 2 draft review, this is layout + slot aware.
 */
export async function fetchFinalPreviewData(versionId: string): Promise<FinalPreviewFetchResult> {
  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  const { data: versionRow, error: versionError } = await supabase
    .from('article_versions')
    .select(`
      id,
      article_draft_id,
      version_number,
      version_status,
      title,
      slug,
      excerpt,
      seo_title,
      seo_description,
      seo_keywords,
      body_structured,
      layout_id,
      layout_key_snap,
      created_at
    `)
    .eq('id', versionId)
    .single()

  if (versionError || !versionRow) {
    return {
      ok: false,
      error: versionError?.code === 'PGRST116'
        ? 'Article version not found.'
        : `Failed to load article version: ${versionError?.message ?? 'Unknown error.'}`,
      notFound: versionError?.code === 'PGRST116',
    }
  }

  const draftId = versionRow.article_draft_id as string

  const [draftResult, siteResult] = await Promise.all([
    supabase
      .from('article_drafts')
      .select('id, content_request_id, draft_status, layout_id')
      .eq('id', draftId)
      .single(),
    supabase
      .from('sites')
      .select('id, slug, name, domain, default_locale')
      .eq('domain', siteConfig.domain)
      .single(),
  ])

  if (draftResult.error || !draftResult.data) {
    return { ok: false, error: 'Failed to load parent draft. The version may be orphaned.' }
  }

  if (siteResult.error || !siteResult.data) {
    return { ok: false, error: `Failed to resolve site context for ${siteConfig.domain}.` }
  }

  const contentRequestId = draftResult.data.content_request_id as string

  const { data: requestRow, error: requestError } = await supabase
    .from('content_requests')
    .select('id, title')
    .eq('id', contentRequestId)
    .single()

  if (requestError || !requestRow) {
    return { ok: false, error: 'Failed to load content request context for this version.' }
  }

  const context: PreviewContext = {
    versionId: versionRow.id as string,
    draftId,
    contentRequestId,
    contentRequestTitle: requestRow.title as string,
    versionNumber: versionRow.version_number as number,
    versionStatus: versionRow.version_status as string,
    draftStatus: draftResult.data.draft_status as string,
    title: versionRow.title as string,
    layoutKey: (versionRow.layout_key_snap as string | null) ?? null,
    finalApprovalStatus: null,
    finalApprovalAt: null,
    finalApprovalNotes: null,
    publishJobId: null,
    publishJobStatus: null,
    publishJobCreatedAt: null,
  }

  const [latestApprovalResult, latestPublishJobResult] = await Promise.all([
    supabase
      .from('approvals')
      .select('approval_status, decision_notes, requested_changes, approved_at, rejected_at, created_at')
      .eq('article_draft_id', draftId)
      .eq('approval_stage', 'final')
      .order('created_at', { ascending: false })
      .limit(1),
    supabase
      .from('publish_jobs')
      .select('id, job_status, created_at')
      .eq('article_draft_id', draftId)
      .order('created_at', { ascending: false })
      .limit(1),
  ])

  const latestApproval = (latestApprovalResult.data?.[0] ?? null) as ApprovalRow | null
  if (latestApproval) {
    context.finalApprovalStatus = latestApproval.approval_status
    context.finalApprovalAt = latestApproval.approved_at
      ?? latestApproval.rejected_at
      ?? latestApproval.created_at
    context.finalApprovalNotes = latestApproval.decision_notes
      ?? latestApproval.requested_changes
      ?? null
  }

  const latestPublishJob = (latestPublishJobResult.data?.[0] ?? null) as PublishJobRow | null
  if (latestPublishJob) {
    context.publishJobId = latestPublishJob.id
    context.publishJobStatus = latestPublishJob.job_status
    context.publishJobCreatedAt = latestPublishJob.created_at
  }

  const site = siteResult.data as SiteRow
  const translationOverlay = await loadApprovedTranslationOverlay(
    supabase,
    versionRow.id as string,
    'pl',
    site.default_locale,
  )

  const selectedLayoutId =
    (draftResult.data.layout_id as string | null) ??
    (versionRow.layout_id as string | null)
  if (!selectedLayoutId) {
    return {
      ok: true,
      context,
      payload: null,
      issues: [{
        slotKey: null,
        issueType: 'no_layout_selected',
        issueMessage: 'No layout is selected for this version. Assign a layout first.',
      }],
    }
  }

  const [layoutResult, slotsResult] = await Promise.all([
    supabase
      .from('layouts')
      .select('id, layout_key, name, schema_version, layout_definition')
      .eq('id', selectedLayoutId)
      .single(),
    supabase
      .from('layout_slots')
      .select('slot_key, slot_name, slot_type, is_required, display_order, slot_config')
      .eq('layout_id', selectedLayoutId)
      .order('display_order', { ascending: true }),
  ])

  if (layoutResult.error || !layoutResult.data) {
    return { ok: false, error: 'Selected layout could not be loaded. Please re-save layout assignment.' }
  }

  if (slotsResult.error) {
    return { ok: false, error: `Failed to load layout slots: ${slotsResult.error.message}` }
  }

  const layout = layoutResult.data as LayoutRow
  const slotRows = (slotsResult.data ?? []) as LayoutSlotRow[]

  if (slotRows.length === 0) {
    return {
      ok: true,
      context,
      payload: null,
      issues: [{
        slotKey: null,
        issueType: 'layout_slots_missing',
        issueMessage: 'The selected layout has no slots configured.',
      }],
    }
  }

  const slotDefinitions = buildSlotDefinitions(slotRows)

  // Adapter note: this is the only app-local mapping from persisted JSON to
  // canonical @shelly/rendering block payload objects.
  const blocks = translationOverlay
    ? translationOverlay.bodyBlocks
    : adaptBodyStructuredToRenderableBlocks(versionRow.body_structured ?? null)
  const slotAssetSelectionBySlot = extractSlotAssetSelections(versionRow.body_structured ?? null)

  const blockAssetIds = collectImageAssetIds(blocks)
  const assignedSlotAssetIds = Array.from(slotAssetSelectionBySlot.values())
  const assetIds = Array.from(new Set([...blockAssetIds, ...assignedSlotAssetIds]))

  const assetsById = new Map<string, ResolvedAsset>()
  if (assetIds.length > 0) {
    const { data: assetRows, error: assetsError } = await supabase
      .from('assets')
      .select('id, storage_bucket, storage_path, alt_text, caption, attribution, mime_type, width_px, height_px')
      .in('id', assetIds)

    if (assetsError) {
      return { ok: false, error: `Failed to load referenced assets: ${assetsError.message}` }
    }

    for (const row of (assetRows ?? []) as AssetRow[]) {
      assetsById.set(row.id, {
        asset_id: row.id,
        // Resolve storage paths into renderable URLs consumed by slot assignments.
        public_url: resolvePublicUrl(supabase, row),
        alt_text: row.alt_text,
        caption: row.caption,
        attribution: row.attribution,
        mime_type: row.mime_type,
        width_px: row.width_px,
        height_px: row.height_px,
      })
    }
  }

  const slots = buildAssignments({
    versionId: versionRow.id as string,
    slotDefinitions,
    blocks,
    slotAssetSelectionBySlot,
    assetsById,
  })

  const readinessIssues = buildReadinessIssues({ slotDefinitions, slots, blocks })

  const effectiveSlug = translationOverlay?.slug ?? (versionRow.slug as string)
  const localePrefix = translationOverlay ? '/pl' : ''
  const canonicalUrl = `https://${site.domain}${localePrefix}${siteConfig.articlesPathPrefix}/${effectiveSlug}`

  const payload: PreviewArticlePayload = {
    schema_version: 1,
    assembled_at: new Date().toISOString(),
    version_id: versionRow.id as string,
    draft_id: draftId,
    version_number: versionRow.version_number as number,
    version_status: versionRow.version_status as string,
    is_preview_ready: true,
    readiness_status: 'ready',
    readiness_issues: [],
    missing_required_slot_count: 0,
    invalid_assignment_count: 0,
    total_issue_count: 0,
    article: {
      title: translationOverlay?.title ?? (versionRow.title as string),
      slug: effectiveSlug,
      excerpt: translationOverlay?.excerpt ?? (versionRow.excerpt as string | null),
      seo_title: translationOverlay?.seoTitle ?? (versionRow.seo_title as string | null),
      seo_description: translationOverlay?.seoDescription ?? (versionRow.seo_description as string | null),
      seo_keywords: translationOverlay?.seoKeywords ?? (versionRow.seo_keywords as string[] | null) ?? [],
    },
    layout: {
      layout_key: layout.layout_key,
      name: layout.name,
      schema_version: layout.schema_version,
      slot_order: resolveSlotOrder(layout, slotRows),
    },
    slot_definitions: slotDefinitions,
    slots,
    delivery: {
      publish_job_id: `preview:${versionRow.id as string}`,
      published_at: versionRow.created_at as string,
      canonical_url: canonicalUrl,
      publish_mode: 'preview',
    },
    preview: {
      source: 'admin_final_preview',
      issue_count: readinessIssues.length,
    },
    site: {
      site_id: site.id,
      site_slug: site.slug,
      name: site.name,
      domain: site.domain,
      default_locale: site.default_locale,
      target_locale: translationOverlay ? 'pl' : site.default_locale,
    },
  }

  return {
    ok: true,
    context,
    payload,
    issues: readinessIssues,
  }
}

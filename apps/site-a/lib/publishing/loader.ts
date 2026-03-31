import 'server-only'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isLayoutRegistered } from '@shelly/rendering'
import type {
  BlockPayload,
  PublishedArticlePayload,
  ResolvedAsset,
  SlotAssignment,
  SlotDefinition,
} from '@shelly/rendering'
import type { PublisherInput } from '@shelly/publishing'
import { isLayoutEnabledForSite } from '@shelly/publishing'
import { adaptBodyStructuredToRenderableBlocks } from '@/lib/admin/body-structured-rendering-adapter'
import { loadApprovedTranslationOverlay } from '@/lib/admin/translation-overlay'
import { siteConfig } from '@/lib/site-config'
import type {
  SiteAPublishLoadedContext,
  SiteAPublishPayload,
  SiteAPublishValidationIssue,
} from './types'

interface PublishJobDbRow {
  id: string
  content_request_target_id: string
  article_draft_id: string
  article_version_id: string | null
  publish_mode: string
  job_status: string
}

interface SiteTargetRow {
  id: string
  target_locale: string | null
  sites:
    | {
        id: string
        slug: string
        name: string | null
        domain: string
        default_locale: string
      }
    | Array<{
        id: string
        slug: string
        name: string | null
        domain: string
        default_locale: string
      }>
    | null
}

interface DraftRow {
  id: string
  layout_id: string | null
  draft_status: string
}

interface VersionRow {
  id: string
  article_draft_id: string
  version_number: number
  version_status: string
  title: string
  slug: string
  excerpt: string | null
  seo_title: string | null
  seo_description: string | null
  seo_keywords: string[] | null
  body_structured: unknown
  layout_id: string | null
  created_at: string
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

function makeClient(): SupabaseClient {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  }

  return createClient(supabaseUrl, serviceKey)
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function normalizeBlockRoot(bodyStructured: unknown): unknown[] {
  if (Array.isArray(bodyStructured)) return bodyStructured
  const root = asObject(bodyStructured)
  if (!root) return []
  if (Array.isArray(root.blocks)) return root.blocks
  if (Array.isArray(root.sections)) return root.sections
  return []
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

function extractSlotAssetSelections(bodyStructured: unknown): Map<string, string> {
  const selections = new Map<string, string>()

  for (const rawBlock of normalizeBlockRoot(bodyStructured)) {
    const block = asObject(rawBlock)
    if (!block || block.type !== 'image') continue

    const slotKey = asString(block.slot)
    if (!slotKey) continue

    const data = asObject(block.data)
    const assetId = asString(data?.asset_id)
    if (!assetId) continue

    selections.set(slotKey, assetId)
  }

  return selections
}

function buildSlotDefinitions(slotRows: LayoutSlotRow[]): SlotDefinition[] {
  return slotRows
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

function remapLegacySlotKey(slotKey: string, slotDefinitions: SlotDefinition[]): string {
  const known = new Set(slotDefinitions.map((slot) => slot.slot_key))
  if (known.has(slotKey)) return slotKey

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

function slotAllowsBlockType(slot: SlotDefinition, blockType: BlockPayload['type']): boolean {
  const allowed = slot.slot_config?.allowed_block_types

  if (Array.isArray(allowed)) {
    return allowed.some((value) => asString(value) === blockType)
  }

  if (slot.slot_type === 'media') return blockType === 'image'
  if (slot.slot_type === 'content') return blockType !== 'image'
  return true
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

    const assignments: SlotAssignment[] = slotBlocks.map((block, idx) => {
      let asset: ResolvedAsset | null = null
      if (block.type === 'image') {
        const data = asObject(block.data)
        const assetId = asString(data?.asset_id)
        if (assetId) {
          asset = assetsById.get(assetId) ?? null
        }
      }

      return {
        assignment_id: `publish:${versionId}:${slotDef.slot_key}:${idx + 1}`,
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
      assignments.push({
        assignment_id: `publish:${versionId}:${slotDef.slot_key}:asset_ref`,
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

  return slots
}

function resolveSlotOrder(layout: LayoutRow, slotRows: LayoutSlotRow[]): string[] {
  const definition = layout.layout_definition
  const hint = definition ? definition.slot_display_order_hint : null

  if (Array.isArray(hint)) {
    const keys = hint
      .map((value) => asString(value))
      .filter((value): value is string => value !== null)
    if (keys.length > 0) return keys
  }

  return slotRows
    .slice()
    .sort((a, b) => a.display_order - b.display_order)
    .map((slot) => slot.slot_key)
}

function resolvePublicUrl(supabase: SupabaseClient, row: AssetRow): string {
  const { data } = supabase.storage
    .from(row.storage_bucket)
    .getPublicUrl(row.storage_path)

  return data.publicUrl ?? ''
}

function buildCanonicalPath(slug: string): string {
  const normalizedPrefix = siteConfig.articlesPathPrefix.startsWith('/')
    ? siteConfig.articlesPathPrefix
    : `/${siteConfig.articlesPathPrefix}`

  return `${normalizedPrefix.replace(/\/$/, '')}/${slug}`
}

function buildValidationIssues(params: {
  hasApprovedFinal: boolean
  layout: LayoutRow | null
  slotRows: LayoutSlotRow[]
  slotDefinitions: SlotDefinition[]
  slotAssignments: Record<string, SlotAssignment[]>
  slug: string
}): SiteAPublishValidationIssue[] {
  const issues: SiteAPublishValidationIssue[] = []

  if (!params.hasApprovedFinal) {
    issues.push({
      code: 'final_approval_missing',
      message: 'A final approved approval record is required before publishing.',
      retryable: false,
    })
  }

  if (!params.layout) {
    issues.push({
      code: 'layout_missing',
      message: 'No selected layout was found on the article draft/version.',
      retryable: false,
    })
  }

  if (params.layout && !isLayoutRegistered(params.layout.layout_key)) {
    issues.push({
      code: 'layout_not_registered',
      message: `Layout key "${params.layout.layout_key}" is not registered in @shelly/rendering.`,
      retryable: false,
      details: { layout_key: params.layout.layout_key },
    })
  }

  if (params.layout && !isLayoutEnabledForSite(params.layout.layout_key, siteConfig.publishCapabilities)) {
    issues.push({
      code: 'layout_not_enabled_for_site',
      message: `Layout key "${params.layout.layout_key}" is not enabled for ${siteConfig.siteKey}.`,
      retryable: false,
      details: {
        layout_key: params.layout.layout_key,
        site_key: siteConfig.siteKey,
      },
    })
  }

  if (params.layout && params.slotRows.length === 0) {
    issues.push({
      code: 'layout_slots_missing',
      message: 'The selected layout has no configured slots.',
      retryable: false,
    })
  }

  for (const slotDef of params.slotDefinitions) {
    const assignments = params.slotAssignments[slotDef.slot_key] ?? []

    if (slotDef.is_required && assignments.length === 0) {
      issues.push({
        code: 'required_slot_unassigned',
        message: `Required slot "${slotDef.slot_key}" has no assignments.`,
        retryable: false,
        details: { slot_key: slotDef.slot_key },
      })
      continue
    }

    const slotSupportsMedia = slotDef.slot_type === 'media' || slotDef.slot_type === 'mixed'
    if (!slotSupportsMedia || !slotDef.is_required) continue

    const hasResolvedAsset = assignments.some((assignment) => assignment.asset !== null)
    if (!hasResolvedAsset) {
      issues.push({
        code: 'required_media_slot_missing_asset',
        message: `Required media slot "${slotDef.slot_key}" has no assigned image asset.`,
        retryable: false,
        details: { slot_key: slotDef.slot_key },
      })
    }
  }

  const safeSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(params.slug)
  if (!safeSlug) {
    issues.push({
      code: 'slug_invalid',
      message: `Slug "${params.slug}" is not URL-safe for ${siteConfig.siteKey} route mapping.`,
      retryable: false,
      details: { slug: params.slug },
    })
  }

  return issues
}

export async function loadSiteAPublishContext(input: PublisherInput): Promise<SiteAPublishLoadedContext> {
  const supabase = makeClient()
  const jobId = input.job.id

  const { data: jobRow, error: jobError } = await supabase
    .from('publish_jobs')
    .select('id, content_request_target_id, article_draft_id, article_version_id, publish_mode, job_status')
    .eq('id', jobId)
    .single()

  if (jobError || !jobRow) {
    throw new Error(`publish_jobs row ${jobId} could not be loaded: ${jobError?.message ?? 'not found'}`)
  }

  const typedJob = jobRow as PublishJobDbRow
  if (!typedJob.article_version_id) {
    const err = new Error('Publish job has no approved article_version_id.')
    ;(err as Error & { code: string }).code = 'approved_version_missing'
    throw err
  }

  const [targetResult, draftResult, versionResult, approvalResult] = await Promise.all([
    supabase
      .from('content_request_targets')
      .select('id, target_locale, sites!inner(id, slug, name, domain, default_locale)')
      .eq('id', typedJob.content_request_target_id)
      .single(),
    supabase
      .from('article_drafts')
      .select('id, layout_id, draft_status')
      .eq('id', typedJob.article_draft_id)
      .single(),
    supabase
      .from('article_versions')
      .select('id, article_draft_id, version_number, version_status, title, slug, excerpt, seo_title, seo_description, seo_keywords, body_structured, layout_id, created_at')
      .eq('id', typedJob.article_version_id)
      .single(),
    supabase
      .from('approvals')
      .select('approval_status, approved_at')
      .eq('article_draft_id', typedJob.article_draft_id)
      .eq('approval_stage', 'final')
      .eq('approval_status', 'approved')
      .order('created_at', { ascending: false })
      .limit(1),
  ])

  if (targetResult.error || !targetResult.data) {
    throw new Error(`content_request_target not found for publish job ${jobId}`)
  }
  if (draftResult.error || !draftResult.data) {
    throw new Error(`article_draft not found for publish job ${jobId}`)
  }
  if (versionResult.error || !versionResult.data) {
    throw new Error(`article_version not found for publish job ${jobId}`)
  }

  const siteTarget = targetResult.data as SiteTargetRow
  const site = Array.isArray(siteTarget.sites)
    ? (siteTarget.sites[0] ?? null)
    : siteTarget.sites

  if (!site) {
    throw new Error(`Target site for publish job ${jobId} could not be resolved.`)
  }

  if (site.domain !== siteConfig.domain) {
    throw new Error(`Publish job ${jobId} is for domain ${site.domain}, not this site-a deployment (${siteConfig.domain}).`)
  }

  const draft = draftResult.data as DraftRow
  const version = versionResult.data as VersionRow
  const targetLocale = siteTarget.target_locale ?? site.default_locale
  const translationOverlay = await loadApprovedTranslationOverlay(
    supabase, version.id, targetLocale, site.default_locale,
  )
  const selectedLayoutId = version.layout_id ?? draft.layout_id

  let layout: LayoutRow | null = null
  let slotRows: LayoutSlotRow[] = []

  if (selectedLayoutId) {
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
      throw new Error(`Selected layout ${selectedLayoutId} could not be loaded.`)
    }
    if (slotsResult.error) {
      throw new Error(`Layout slots for ${selectedLayoutId} could not be loaded: ${slotsResult.error.message}`)
    }

    layout = layoutResult.data as LayoutRow
    slotRows = (slotsResult.data ?? []) as LayoutSlotRow[]
  }

  const blocks = translationOverlay
    ? translationOverlay.bodyBlocks
    : adaptBodyStructuredToRenderableBlocks(version.body_structured ?? null)
  const slotDefinitions = buildSlotDefinitions(slotRows)
  const slotAssetSelectionBySlot = extractSlotAssetSelections(version.body_structured ?? null)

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
      throw new Error(`Referenced assets failed to load: ${assetsError.message}`)
    }

    for (const row of (assetRows ?? []) as AssetRow[]) {
      assetsById.set(row.id, {
        asset_id: row.id,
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

  const slotAssignments = buildAssignments({
    versionId: version.id,
    slotDefinitions,
    blocks,
    slotAssetSelectionBySlot,
    assetsById,
  })

  const effectiveSlug = translationOverlay?.slug ?? version.slug
  const canonicalPath = buildCanonicalPath(effectiveSlug)
  const canonicalUrl = `https://${site.domain}${canonicalPath}`

  const renderPayload: PublishedArticlePayload = {
    schema_version: 1,
    assembled_at: input.attempt_started_at,
    version_id: version.id,
    draft_id: draft.id,
    version_number: version.version_number,
    version_status: version.version_status,
    is_preview_ready: true,
    readiness_status: 'ready',
    readiness_issues: [],
    missing_required_slot_count: 0,
    invalid_assignment_count: 0,
    total_issue_count: 0,
    article: {
      title: translationOverlay?.title ?? version.title,
      slug: translationOverlay?.slug ?? version.slug,
      excerpt: translationOverlay?.excerpt ?? version.excerpt,
      seo_title: translationOverlay?.seoTitle ?? version.seo_title,
      seo_description: translationOverlay?.seoDescription ?? version.seo_description,
      seo_keywords: translationOverlay?.seoKeywords ?? version.seo_keywords ?? [],
    },
    layout: {
      layout_key: layout?.layout_key ?? 'unknown',
      name: layout?.name ?? 'Unknown layout',
      schema_version: layout?.schema_version ?? 1,
      slot_order: layout ? resolveSlotOrder(layout, slotRows) : [],
    },
    slot_definitions: slotDefinitions,
    slots: slotAssignments,
    delivery: {
      publish_job_id: typedJob.id,
      published_at: input.attempt_started_at,
      canonical_url: canonicalUrl,
      publish_mode: typedJob.publish_mode,
    },
    site: {
      site_id: site.id,
      site_slug: site.slug,
      name: site.name ?? site.slug,
      domain: site.domain,
      default_locale: site.default_locale,
      target_locale: targetLocale,
    },
  }

  const payload: SiteAPublishPayload = {
    article: {
      content_request_target_id: typedJob.content_request_target_id,
      article_draft_id: typedJob.article_draft_id,
      article_version_id: typedJob.article_version_id,
      publish_job_id: typedJob.id,
    },
    slug: translationOverlay?.slug ?? version.slug,
    title: translationOverlay?.title ?? version.title,
    excerpt: translationOverlay?.excerpt ?? version.excerpt,
    seo: {
      seo_title: translationOverlay?.seoTitle ?? version.seo_title,
      seo_description: translationOverlay?.seoDescription ?? version.seo_description,
      seo_keywords: translationOverlay?.seoKeywords ?? version.seo_keywords ?? [],
    },
    layout: {
      layout_id: layout?.id ?? '',
      layout_key: layout?.layout_key ?? 'unknown',
      layout_name: layout?.name ?? 'Unknown layout',
      schema_version: layout?.schema_version ?? 1,
      slot_order: layout ? resolveSlotOrder(layout, slotRows) : [],
    },
    body_structured: version.body_structured ?? null,
    structured_blocks: blocks,
    slot_definitions: slotDefinitions,
    slot_assignments: slotAssignments,
    referenced_assets: Array.from(assetsById.values()),
    target: {
      site_id: site.id,
      site_slug: site.slug,
      site_name: site.name ?? site.slug,
      site_domain: site.domain,
      target_locale: siteTarget.target_locale ?? site.default_locale,
    },
    canonical_path: canonicalPath,
    canonical_url: canonicalUrl,
    publish_timestamp: input.attempt_started_at,
    publish_mode: typedJob.publish_mode,
    render_payload: renderPayload,
  }

  const hasApprovedFinal = (approvalResult.data?.length ?? 0) > 0
  const validationIssues = buildValidationIssues({
    hasApprovedFinal,
    layout,
    slotRows,
    slotDefinitions,
    slotAssignments,
    slug: effectiveSlug,
  })

  return {
    job: input.job,
    payload,
    validation_issues: validationIssues,
  }
}

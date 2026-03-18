import { Gpt2Payload } from '../types/index.js'

export interface Gpt2QualityRuleFailure {
  rule: string
  section: 'intro' | 'body' | 'conclusion' | 'article' | 'global'
  message: string
  expected: string
  actual: string
}

export interface Gpt2QualityMetrics {
  is_comparison_style: boolean
  intro_prose_words: number
  body_prose_words: number
  conclusion_prose_words: number
  body_list_words: number
  body_narrative_blocks: number
  body_list_blocks: number
  body_list_word_share: number
  body_comparison_markers: number
  conclusion_verdict_markers: number
  conclusion_recommendation_markers: number
}

export interface Gpt2EditorialQualityThresholds {
  intro_min_prose_words: number
  body_min_prose_words: number
  conclusion_min_prose_words: number
  body_min_narrative_blocks: number
  body_max_list_word_share: number
  body_max_list_to_narrative_block_ratio: number
  comparison_min_markers_in_body: number
  comparison_min_verdict_markers_in_conclusion: number
  comparison_min_recommendation_markers_in_conclusion: number
}

export const DEFAULT_GPT2_EDITORIAL_QUALITY_THRESHOLDS: Gpt2EditorialQualityThresholds = {
  intro_min_prose_words: 90,
  body_min_prose_words: 520,
  conclusion_min_prose_words: 90,
  body_min_narrative_blocks: 3,
  body_max_list_word_share: 0.45,
  body_max_list_to_narrative_block_ratio: 1,
  comparison_min_markers_in_body: 3,
  comparison_min_verdict_markers_in_conclusion: 2,
  comparison_min_recommendation_markers_in_conclusion: 1,
}

export type Gpt2EditorialQualityResult =
  | {
      ok: true
      failures: []
      metrics: Gpt2QualityMetrics
      thresholds: Gpt2EditorialQualityThresholds
    }
  | {
      ok: false
      failures: Gpt2QualityRuleFailure[]
      metrics: Gpt2QualityMetrics
      thresholds: Gpt2EditorialQualityThresholds
    }

const COMPARISON_STYLE_RE =
  /\b(vs\.?|versus|compare|comparison|alternatives?|head-?to-?head|best\s+for|which\s+is\s+better|top\s+\d+)\b/i

const COMPARISON_REASONING_RE =
  /\b(compared|comparison|versus|while|whereas|in contrast|on the other hand|however|trade[-\s]?offs?|advantage|disadvantage|better fit|best for|weaker|stronger|outperforms?)\b/gi

const VERDICT_REASONING_RE =
  /\b(overall|bottom line|in summary|ultimately|the verdict|because|since|therefore|as a result|that said)\b/gi

const RECOMMENDATION_RE =
  /\b(we recommend|our recommendation|choose|pick|go with|best for|ideal for|if you\s+need|if your team)\b/gi

function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function toWords(text: string): number {
  const plain = stripHtml(text)
  if (!plain) return 0
  const words = plain.match(/[A-Za-z0-9']+/g)
  return words ? words.length : 0
}

function countMatches(text: string, pattern: RegExp): number {
  const plain = stripHtml(text)
  if (!plain) return 0
  const matches = plain.match(pattern)
  return matches ? matches.length : 0
}

function isNarrativeBlockType(type: string): boolean {
  return type === 'paragraph' || type === 'callout' || type === 'quote'
}

function collectBlockText(block: Gpt2Payload['body_structured']['blocks'][number]): {
  narrativeText: string
  listText: string
} {
  const data = (block.data ?? {}) as Record<string, unknown>

  if (block.type === 'paragraph' || block.type === 'quote' || block.type === 'callout') {
    const html = typeof data['html'] === 'string' ? data['html'] : ''
    return { narrativeText: html, listText: '' }
  }

  if (block.type === 'list') {
    const items = Array.isArray(data['items']) ? (data['items'] as Array<Record<string, unknown>>) : []
    const text = items
      .map((item) => (typeof item['html'] === 'string' ? item['html'] : ''))
      .filter(Boolean)
      .join(' ')

    return { narrativeText: '', listText: text }
  }

  return { narrativeText: '', listText: '' }
}

function resolveSlot(
  block: Gpt2Payload['body_structured']['blocks'][number],
  index: number,
  total: number,
): 'intro' | 'body' | 'conclusion' {
  const slot = (block.slot ?? '').toString().trim().toLowerCase()
  if (slot === 'intro' || slot === 'body' || slot === 'conclusion') {
    return slot
  }

  if (total <= 2) {
    return index === 0 ? 'intro' : 'conclusion'
  }

  const firstBoundary = Math.max(1, Math.floor(total * 0.2))
  const lastBoundary = Math.max(total - Math.max(1, Math.floor(total * 0.2)), firstBoundary + 1)
  if (index < firstBoundary) return 'intro'
  if (index >= lastBoundary) return 'conclusion'
  return 'body'
}

function isComparisonStyle(payload: Gpt2Payload): boolean {
  const headingText = payload.body_structured.blocks
    .filter((block) => block.type === 'heading')
    .map((block) => {
      const data = block.data as Record<string, unknown>
      return typeof data['text'] === 'string' ? data['text'] : ''
    })
    .join(' ')

  const candidate = [payload.article.title, payload.article.excerpt, headingText].join(' ')
  return COMPARISON_STYLE_RE.test(candidate)
}

function pushFailure(
  failures: Gpt2QualityRuleFailure[],
  failure: Gpt2QualityRuleFailure,
): void {
  failures.push(failure)
}

export function validateGpt2EditorialQuality(
  payload: Gpt2Payload,
  thresholds: Gpt2EditorialQualityThresholds = DEFAULT_GPT2_EDITORIAL_QUALITY_THRESHOLDS,
): Gpt2EditorialQualityResult {
  const sortedBlocks = [...payload.body_structured.blocks].sort((a, b) => a.order - b.order)
  const totalBlocks = sortedBlocks.length

  let introProseWords = 0
  let bodyProseWords = 0
  let conclusionProseWords = 0
  let bodyListWords = 0
  let bodyNarrativeBlocks = 0
  let bodyListBlocks = 0
  let bodyComparisonMarkers = 0
  let conclusionVerdictMarkers = 0
  let conclusionRecommendationMarkers = 0

  for (let i = 0; i < sortedBlocks.length; i++) {
    const block = sortedBlocks[i]!
    const slot = resolveSlot(block, i, totalBlocks)
    const { narrativeText, listText } = collectBlockText(block)

    const narrativeWords = toWords(narrativeText)
    const listWords = toWords(listText)

    if (slot === 'intro') {
      introProseWords += narrativeWords
    }

    if (slot === 'body') {
      bodyProseWords += narrativeWords
      bodyListWords += listWords

      if (isNarrativeBlockType(block.type) && narrativeWords > 0) {
        bodyNarrativeBlocks += 1
      }
      if (block.type === 'list' && listWords > 0) {
        bodyListBlocks += 1
      }

      bodyComparisonMarkers += countMatches(narrativeText, COMPARISON_REASONING_RE)
      bodyComparisonMarkers += countMatches(listText, COMPARISON_REASONING_RE)
    }

    if (slot === 'conclusion') {
      conclusionProseWords += narrativeWords
      conclusionVerdictMarkers += countMatches(narrativeText, VERDICT_REASONING_RE)
      conclusionRecommendationMarkers += countMatches(narrativeText, RECOMMENDATION_RE)
    }
  }

  const totalBodyWords = bodyProseWords + bodyListWords
  const bodyListWordShare = totalBodyWords > 0 ? bodyListWords / totalBodyWords : 0

  const metrics: Gpt2QualityMetrics = {
    is_comparison_style: isComparisonStyle(payload),
    intro_prose_words: introProseWords,
    body_prose_words: bodyProseWords,
    conclusion_prose_words: conclusionProseWords,
    body_list_words: bodyListWords,
    body_narrative_blocks: bodyNarrativeBlocks,
    body_list_blocks: bodyListBlocks,
    body_list_word_share: Number(bodyListWordShare.toFixed(4)),
    body_comparison_markers: bodyComparisonMarkers,
    conclusion_verdict_markers: conclusionVerdictMarkers,
    conclusion_recommendation_markers: conclusionRecommendationMarkers,
  }

  const failures: Gpt2QualityRuleFailure[] = []

  if (introProseWords < thresholds.intro_min_prose_words) {
    pushFailure(failures, {
      rule: 'intro_min_prose_words',
      section: 'intro',
      message: 'Intro section is too thin; add substantial opening context before analysis.',
      expected: `>= ${thresholds.intro_min_prose_words} prose words`,
      actual: `${introProseWords} prose words`,
    })
  }

  if (bodyProseWords < thresholds.body_min_prose_words) {
    pushFailure(failures, {
      rule: 'body_min_prose_words',
      section: 'body',
      message: 'Main analysis is too short; expand explanatory prose in core comparison sections.',
      expected: `>= ${thresholds.body_min_prose_words} prose words`,
      actual: `${bodyProseWords} prose words`,
    })
  }

  if (conclusionProseWords < thresholds.conclusion_min_prose_words) {
    pushFailure(failures, {
      rule: 'conclusion_min_prose_words',
      section: 'conclusion',
      message: 'Conclusion/verdict is too brief; provide a meaningful synthesis and recommendation.',
      expected: `>= ${thresholds.conclusion_min_prose_words} prose words`,
      actual: `${conclusionProseWords} prose words`,
    })
  }

  if (bodyNarrativeBlocks < thresholds.body_min_narrative_blocks) {
    pushFailure(failures, {
      rule: 'body_min_narrative_blocks',
      section: 'body',
      message: 'Core analysis relies on too few narrative blocks.',
      expected: `>= ${thresholds.body_min_narrative_blocks} narrative blocks`,
      actual: `${bodyNarrativeBlocks} narrative blocks`,
    })
  }

  if (bodyListWordShare > thresholds.body_max_list_word_share) {
    pushFailure(failures, {
      rule: 'body_max_list_word_share',
      section: 'body',
      message: 'Core analysis is too list-heavy; prose should carry most of the reasoning.',
      expected: `<= ${(thresholds.body_max_list_word_share * 100).toFixed(0)}% list-word share`,
      actual: `${(bodyListWordShare * 100).toFixed(1)}% list-word share`,
    })
  }

  const listToNarrativeRatio = bodyNarrativeBlocks > 0 ? bodyListBlocks / bodyNarrativeBlocks : bodyListBlocks
  if (listToNarrativeRatio > thresholds.body_max_list_to_narrative_block_ratio) {
    pushFailure(failures, {
      rule: 'body_max_list_to_narrative_block_ratio',
      section: 'body',
      message: 'Too many list blocks are being used as a substitute for analysis prose.',
      expected: `<= ${thresholds.body_max_list_to_narrative_block_ratio.toFixed(2)} list:narrative ratio`,
      actual: `${listToNarrativeRatio.toFixed(2)} list:narrative ratio`,
    })
  }

  if (metrics.is_comparison_style) {
    if (bodyComparisonMarkers < thresholds.comparison_min_markers_in_body) {
      pushFailure(failures, {
        rule: 'comparison_min_markers_in_body',
        section: 'body',
        message: 'Comparison-style draft lacks explicit comparative reasoning language.',
        expected: `>= ${thresholds.comparison_min_markers_in_body} comparison markers`,
        actual: `${bodyComparisonMarkers} comparison markers`,
      })
    }

    if (conclusionVerdictMarkers < thresholds.comparison_min_verdict_markers_in_conclusion) {
      pushFailure(failures, {
        rule: 'comparison_min_verdict_markers_in_conclusion',
        section: 'conclusion',
        message: 'Conclusion is missing meaningful verdict synthesis for a comparison article.',
        expected: `>= ${thresholds.comparison_min_verdict_markers_in_conclusion} verdict markers`,
        actual: `${conclusionVerdictMarkers} verdict markers`,
      })
    }

    if (conclusionRecommendationMarkers < thresholds.comparison_min_recommendation_markers_in_conclusion) {
      pushFailure(failures, {
        rule: 'comparison_min_recommendation_markers_in_conclusion',
        section: 'conclusion',
        message: 'Comparison-style conclusion must include a concrete recommendation signal.',
        expected: `>= ${thresholds.comparison_min_recommendation_markers_in_conclusion} recommendation markers`,
        actual: `${conclusionRecommendationMarkers} recommendation markers`,
      })
    }
  }

  if (failures.length > 0) {
    return { ok: false, failures, metrics, thresholds }
  }

  return { ok: true, failures: [], metrics, thresholds }
}
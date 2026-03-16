/**
 * apps/site-a/lib/ai/gpt1-schema.ts
 *
 * JSON schema contract for GPT 1 responses in apps/site-a.
 *
 * The richer brief contract is defined here as first-class keys with strict mode,
 * so OpenAI must return each field (no collapsed single-summary responses).
 *
 * CONTRACT VERSION: 3
 */

// ─── Shared primitives ──────────────────────────────────────────────────────

const nullableString = { anyOf: [{ type: 'string' }, { type: 'null' }] } as const
const nullableNumber = { anyOf: [{ type: 'number' }, { type: 'null' }] } as const
const stringArray = { type: 'array', items: { type: 'string' } } as const

// ─── Schema ─────────────────────────────────────────────────────────────────

export const GPT1_SCHEMA = {
  name: 'gpt1_output',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'contract_version',
      'agent',
      'content_request_id',
      'generated_at',
      'run_id',
      'brief',
      'sources',
      'claims',
      'handoff',
    ],
    properties: {
      contract_version: { type: 'number' },
      agent: { type: 'string' },
      content_request_id: { type: 'string' },
      generated_at: { type: 'string' },
      run_id: { type: 'string' },

      // ── brief ─────────────────────────────────────────────────────────────
      // Full editorial research brief for human review.
      // All high-value research sections are first-class to prevent thin briefs.
      brief: {
        type: 'object',
        additionalProperties: false,
        required: [
          'overview_summary',
          'article_goal',
          'audience',
          'search_intent',
          'primary_keyword',
          'secondary_keywords',
          'angle',
          'recommended_outline',
          'questions_to_answer',
          'facts_to_include',
          'cautions_or_evidence_gaps',
          'source_summary',
          'claim_verification_summary',
          'content_goal',
          'suggested_word_count',
          'tone',
          'competing_urls',
          'brief_notes',
        ],
        properties: {
          /** 3-6 sentence editorial synthesis with concrete direction. */
          overview_summary: { type: 'string' },
          /** One sentence: what this article must achieve for the reader. */
          article_goal: { type: 'string' },
          /** Specific audience definition: role + context + knowledge level. */
          audience: { type: 'string' },
          /** Search intent category. */
          search_intent: nullableString,
          /** Primary search keyword phrase. */
          primary_keyword: { type: 'string' },
          /** Supporting search phrases. */
          secondary_keywords: stringArray,
          /** Distinct editorial framing that differentiates the article. */
          angle: { type: 'string' },
          /** Ordered section plan for article development. */
          recommended_outline: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['heading', 'description'],
              properties: {
                heading: { type: 'string' },
                description: nullableString,
              },
            },
          },
          /** Questions the final article must answer. */
          questions_to_answer: stringArray,
          /** Concrete source-backed facts required in final draft. */
          facts_to_include: stringArray,
          /** Explicit cautions and evidence gaps for writer and editor. */
          cautions_or_evidence_gaps: stringArray,
          /** Source quality and coverage summary. */
          source_summary: { type: 'string' },
          /** Claim confidence and verification summary. */
          claim_verification_summary: { type: 'string' },
          /** Classification: informational | commercial | transactional | navigational. */
          content_goal: { type: 'string' },
          /** Recommended article word count based on topic depth. Null if not determinable. */
          suggested_word_count: nullableNumber,
          /** Writing tone guidance. Null if standard professional. */
          tone: nullableString,
          /** URLs of directly competing articles. Empty array if none found. */
          competing_urls: stringArray,
          /** Any other editorial notes for the human reviewer. Null if not needed. */
          brief_notes: nullableString,
        },
      },

      // ── sources ───────────────────────────────────────────────────────────
      // 3–10 traceable, high-quality sources. No invented URLs.
      sources: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'url',
            'title',
            'domain',
            'relevance_score',
            'source_type',
            'excerpt',
            'date_published',
            'is_primary',
            'notes',
          ],
          properties: {
            url: { type: 'string' },
            title: { type: 'string' },
            domain: nullableString,
            relevance_score: nullableNumber,
            /** One of: "article" | "study" | "product_page" | "forum" | "other" */
            source_type: nullableString,
            /** A specific, useful quoted passage from the source (max 300 chars). */
            excerpt: nullableString,
            /** ISO 8601 date, e.g. "2025-11-01". Null if unknown. */
            date_published: nullableString,
            /** true for the 1–3 most important sources. */
            is_primary: { type: 'boolean' },
            /** Editorial note on how this source should be used. */
            notes: nullableString,
          },
        },
      },

      // ── claims ────────────────────────────────────────────────────────────
      // 3–12 specific verifiable assertions drawn from sources.
      // source_url must exactly match a URL already in sources.
      claims: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['claim_text', 'source_url', 'confidence', 'claim_type', 'needs_verification'],
          properties: {
            claim_text: { type: 'string' },
            /** Must exactly match one URL already in sources. */
            source_url: { type: 'string' },
            /** One of: "high" | "medium" | "low" */
            confidence: nullableString,
            /** One of: "factual" | "statistical" | "opinion" | "expert_quote" */
            claim_type: nullableString,
            needs_verification: { type: 'boolean' },
          },
        },
      },

      // ── handoff ───────────────────────────────────────────────────────────
      // ANTI-DUPLICATION CONTRACT:
      // writer_brief is mission/context only.
      // operational_instructions is execution rules only.
      // They are intentionally separate fields so they cannot collapse into one paragraph.
      handoff: {
        type: 'object',
        additionalProperties: false,
        required: [
          'writer_brief',
          'operational_instructions',
          'preferred_structure',
          'target_length',
          'target_locale',
          'image_direction',
        ],
        properties: {
          /**
           * Concise operational task for GPT 2. MAX 100 WORDS.
           * Format: "Write a [content_goal] article about [topic] targeting [audience].
           * Primary keyword: [keyword]. Tone: [tone]. Target: [N] words."
           * DO NOT copy overview_summary. DO NOT repeat the brief. GPT 2 reads the brief itself.
           */
          writer_brief: { type: 'string' },
          /**
           * Operational execution rules for GPT 2.
           * Separate from writer_brief to keep mission/context and execution distinct.
           */
          operational_instructions: {
            type: 'object',
            additionalProperties: false,
            required: ['must_cover', 'must_avoid', 'execution_rules'],
            properties: {
              must_cover: stringArray,
              must_avoid: stringArray,
              execution_rules: stringArray,
            },
          },
          /** Suggested layout: "standard_article" | "listicle" | "comparison" | "how_to" */
          preferred_structure: nullableString,
          /** Target word count for the article. Null defers to brief.suggested_word_count. */
          target_length: nullableNumber,
          /** BCP 47 locale code, e.g. "en", "en-US". Copy from content request. */
          target_locale: { type: 'string' },
          /**
           * Image strategy for the article — describe types and purposes needed.
           * Do NOT provide specific URLs. Null if no image guidance.
           */
          image_direction: nullableString,
        },
      },
    },
  },
} as const
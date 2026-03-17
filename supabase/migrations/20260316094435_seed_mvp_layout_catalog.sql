-- Migration: seed_mvp_layout_catalog
-- Seeds the initial 10-layout MVP catalog and slot definitions used by
-- the Phase 6 admin "Layout and Asset Assignment" UI.
--
-- Rendering support note:
-- - packages/rendering currently has a native component for: standard_article
-- - all other seeded layout keys are still safe because LayoutResolver falls
--   back to FallbackLayout for unknown keys.
--
-- Extension pattern:
-- 1) Add a new layout component to packages/rendering/src/layouts
-- 2) Register it in packages/rendering/src/layouts/LayoutResolver.tsx
-- 3) Keep the same layout_key in layouts + layout_slots data
-- 4) Update layout_definition.rendering_support.mode from "fallback" to "native"

WITH layout_seed AS (
  SELECT *
  FROM (
    VALUES
      (
        'standard_article',
        'Standard Article',
        'General-purpose informational article with intro, body, and conclusion sections.',
        'active',
        1,
        true,
        jsonb_build_object(
          'estimated_word_count', '600-1200',
          'complexity', 'simple',
          'primary_use_case', 'General informational blog post',
          'admin_description', 'Flexible default article layout suitable for most topics.',
          'slot_display_order_hint', jsonb_build_array('hero_image', 'intro', 'body', 'conclusion'),
          'rendering_support', jsonb_build_object('mode', 'native', 'component_key', 'standard_article')
        )
      ),
      (
        'how_to_guide',
        'How-To Guide',
        'Step-by-step instructional layout with prerequisites and summary structure.',
        'active',
        1,
        true,
        jsonb_build_object(
          'estimated_word_count', '800-1500',
          'complexity', 'moderate',
          'primary_use_case', 'Instructional content with sequential steps',
          'admin_description', 'Use when the article teaches readers how to complete a task.',
          'slot_display_order_hint', jsonb_build_array('hero_image', 'intro', 'prerequisites', 'steps', 'tips', 'summary'),
          'rendering_support', jsonb_build_object('mode', 'fallback', 'component_key', null)
        )
      ),
      (
        'comparison',
        'Comparison Article',
        'Side-by-side evaluation layout for products, tools, services, or approaches.',
        'active',
        1,
        true,
        jsonb_build_object(
          'estimated_word_count', '900-1800',
          'complexity', 'moderate',
          'primary_use_case', 'Comparative analysis and recommendation content',
          'admin_description', 'Use when comparing multiple options against shared criteria.',
          'slot_display_order_hint', jsonb_build_array('hero_image', 'intro', 'criteria', 'comparison_body', 'comparison_media', 'verdict'),
          'rendering_support', jsonb_build_object('mode', 'fallback', 'component_key', null)
        )
      ),
      (
        'listicle',
        'Listicle',
        'List-format layout with repeating entries and optional per-item media.',
        'active',
        1,
        true,
        jsonb_build_object(
          'estimated_word_count', '800-2000',
          'complexity', 'simple',
          'primary_use_case', 'Top-N and ranked recommendation posts',
          'admin_description', 'Engagement-friendly list format with one mixed slot for item sequences.',
          'slot_display_order_hint', jsonb_build_array('hero_image', 'intro', 'list_items', 'conclusion'),
          'rendering_support', jsonb_build_object('mode', 'fallback', 'component_key', null)
        )
      ),
      (
        'faq_explainer',
        'FAQ / Explainer',
        'Question-and-answer structure for informational and SEO-focused explainers.',
        'active',
        1,
        true,
        jsonb_build_object(
          'estimated_word_count', '600-1200',
          'complexity', 'simple',
          'primary_use_case', 'FAQ-style educational content',
          'admin_description', 'Use for topic explainers organized as explicit question-answer sections.',
          'slot_display_order_hint', jsonb_build_array('hero_image', 'intro', 'faq_body', 'summary'),
          'rendering_support', jsonb_build_object('mode', 'fallback', 'component_key', null)
        )
      ),
      (
        'opinion_editorial',
        'Opinion / Editorial',
        'Thesis-driven editorial layout with argument, evidence, and closing sections.',
        'active',
        1,
        true,
        jsonb_build_object(
          'estimated_word_count', '700-1400',
          'complexity', 'moderate',
          'primary_use_case', 'Opinion and thought-leadership articles',
          'admin_description', 'Use when the draft argues a clear stance with supporting points.',
          'slot_display_order_hint', jsonb_build_array('hero_image', 'thesis', 'body', 'evidence', 'closing'),
          'rendering_support', jsonb_build_object('mode', 'fallback', 'component_key', null)
        )
      ),
      (
        'case_study',
        'Case Study',
        'Problem-solution-results structure for real-world outcome storytelling.',
        'active',
        1,
        true,
        jsonb_build_object(
          'estimated_word_count', '800-1600',
          'complexity', 'complex',
          'primary_use_case', 'B2B outcomes and success story content',
          'admin_description', 'Use when documenting challenge, solution, and measurable impact.',
          'slot_display_order_hint', jsonb_build_array('hero_image', 'executive_summary', 'challenge', 'solution', 'results', 'results_media', 'testimonial', 'cta'),
          'rendering_support', jsonb_build_object('mode', 'fallback', 'component_key', null)
        )
      ),
      (
        'product_spotlight',
        'Product / Service Spotlight',
        'Single-offer layout for product features, media, pricing notes, and verdict.',
        'active',
        1,
        true,
        jsonb_build_object(
          'estimated_word_count', '700-1400',
          'complexity', 'moderate',
          'primary_use_case', 'Product review and spotlight content',
          'admin_description', 'Use to present one product or service with a clear recommendation.',
          'slot_display_order_hint', jsonb_build_array('hero_image', 'intro', 'features', 'product_media', 'pricing_notes', 'verdict'),
          'rendering_support', jsonb_build_object('mode', 'fallback', 'component_key', null)
        )
      ),
      (
        'trend_news_summary',
        'Trend / News Summary',
        'Fast, scannable format for trend updates and current-event summaries.',
        'active',
        1,
        true,
        jsonb_build_object(
          'estimated_word_count', '400-800',
          'complexity', 'simple',
          'primary_use_case', 'Timely news and trend coverage',
          'admin_description', 'Use for concise updates with context, key points, and source notes.',
          'slot_display_order_hint', jsonb_build_array('hero_image', 'headline_intro', 'context', 'key_points', 'analysis', 'sources_note'),
          'rendering_support', jsonb_build_object('mode', 'fallback', 'component_key', null)
        )
      ),
      (
        'pillar_page',
        'Pillar Page',
        'Long-form reference layout with executive summary, body, media, and conclusion.',
        'active',
        1,
        true,
        jsonb_build_object(
          'estimated_word_count', '2000-5000+',
          'complexity', 'complex',
          'primary_use_case', 'Comprehensive evergreen topic hubs',
          'admin_description', 'Use for deep-dive reference content that anchors a topic cluster.',
          'slot_display_order_hint', jsonb_build_array('hero_image', 'exec_summary', 'toc', 'body', 'supporting_media', 'conclusion'),
          'rendering_support', jsonb_build_object('mode', 'fallback', 'component_key', null)
        )
      )
  ) AS rows(
    layout_key,
    name,
    description,
    layout_status,
    schema_version,
    is_system,
    layout_definition
  )
),
upserted_layouts AS (
  INSERT INTO layouts (
    layout_key,
    name,
    description,
    layout_status,
    schema_version,
    is_system,
    layout_definition,
    updated_at
  )
  SELECT
    layout_key,
    name,
    description,
    layout_status,
    schema_version,
    is_system,
    layout_definition,
    now()
  FROM layout_seed
  ON CONFLICT (layout_key) DO UPDATE
  SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    layout_status = EXCLUDED.layout_status,
    schema_version = EXCLUDED.schema_version,
    is_system = EXCLUDED.is_system,
    layout_definition = EXCLUDED.layout_definition,
    updated_at = now()
  RETURNING id, layout_key
),
slot_seed AS (
  SELECT *
  FROM (
    VALUES
      ('standard_article', 'hero_image', 'Hero Image', 'media', false, 1, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', 1, 'word_limit_hint', null, 'image_dimension_hint', '1200x630')),
      ('standard_article', 'intro', 'Introduction', 'content', true, 2, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 180, 'image_dimension_hint', null)),
      ('standard_article', 'body', 'Body', 'content', true, 3, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'list', 'callout', 'quote'), 'min_blocks', 2, 'max_blocks', null, 'word_limit_hint', 900, 'image_dimension_hint', null)),
      ('standard_article', 'conclusion', 'Conclusion', 'content', true, 4, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'callout'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 180, 'image_dimension_hint', null)),

      ('how_to_guide', 'hero_image', 'Hero Image', 'media', false, 1, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', 1, 'word_limit_hint', null, 'image_dimension_hint', '1200x630')),
      ('how_to_guide', 'intro', 'Overview', 'content', true, 2, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'heading'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 220, 'image_dimension_hint', null)),
      ('how_to_guide', 'prerequisites', 'Prerequisites', 'content', false, 3, jsonb_build_object('allowed_block_types', jsonb_build_array('list', 'callout', 'paragraph'), 'min_blocks', 0, 'max_blocks', 4, 'word_limit_hint', 180, 'image_dimension_hint', null)),
      ('how_to_guide', 'steps', 'Steps', 'content', true, 4, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'list', 'callout'), 'min_blocks', 2, 'max_blocks', null, 'word_limit_hint', 900, 'image_dimension_hint', null)),
      ('how_to_guide', 'tips', 'Tips & Warnings', 'content', false, 5, jsonb_build_object('allowed_block_types', jsonb_build_array('callout', 'paragraph', 'list'), 'min_blocks', 0, 'max_blocks', 6, 'word_limit_hint', 240, 'image_dimension_hint', null)),
      ('how_to_guide', 'summary', 'Summary', 'content', true, 6, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'callout'), 'min_blocks', 1, 'max_blocks', 2, 'word_limit_hint', 180, 'image_dimension_hint', null)),

      ('comparison', 'hero_image', 'Hero Image', 'media', false, 1, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', 1, 'word_limit_hint', null, 'image_dimension_hint', '1200x630')),
      ('comparison', 'intro', 'Introduction', 'content', true, 2, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'heading'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 220, 'image_dimension_hint', null)),
      ('comparison', 'criteria', 'Evaluation Criteria', 'content', true, 3, jsonb_build_object('allowed_block_types', jsonb_build_array('list', 'callout', 'paragraph'), 'min_blocks', 1, 'max_blocks', 4, 'word_limit_hint', 220, 'image_dimension_hint', null)),
      ('comparison', 'comparison_body', 'Comparison', 'content', true, 4, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'list', 'callout', 'quote'), 'min_blocks', 2, 'max_blocks', null, 'word_limit_hint', 1100, 'image_dimension_hint', null)),
      ('comparison', 'comparison_media', 'Comparison Images', 'media', false, 5, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', null, 'word_limit_hint', null, 'image_dimension_hint', '1200x675')),
      ('comparison', 'verdict', 'Verdict', 'content', true, 6, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'callout'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 220, 'image_dimension_hint', null)),

      ('listicle', 'hero_image', 'Hero Image', 'media', false, 1, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', 1, 'word_limit_hint', null, 'image_dimension_hint', '1200x630')),
      ('listicle', 'intro', 'Introduction', 'content', true, 2, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'heading'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 220, 'image_dimension_hint', null)),
      ('listicle', 'list_items', 'List Items', 'mixed', true, 3, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'list', 'callout', 'quote', 'image'), 'min_blocks', 3, 'max_blocks', null, 'word_limit_hint', 1400, 'image_dimension_hint', 'half-width preferred')),
      ('listicle', 'conclusion', 'Conclusion', 'content', true, 4, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'callout'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 200, 'image_dimension_hint', null)),

      ('faq_explainer', 'hero_image', 'Hero Image', 'media', false, 1, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', 1, 'word_limit_hint', null, 'image_dimension_hint', '1200x630')),
      ('faq_explainer', 'intro', 'Topic Overview', 'content', true, 2, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'heading'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 240, 'image_dimension_hint', null)),
      ('faq_explainer', 'faq_body', 'FAQ Body', 'content', true, 3, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'callout', 'list'), 'min_blocks', 2, 'max_blocks', null, 'word_limit_hint', 1000, 'image_dimension_hint', null)),
      ('faq_explainer', 'summary', 'Summary', 'content', false, 4, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'callout'), 'min_blocks', 0, 'max_blocks', 2, 'word_limit_hint', 180, 'image_dimension_hint', null)),

      ('opinion_editorial', 'hero_image', 'Hero Image', 'media', false, 1, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', 1, 'word_limit_hint', null, 'image_dimension_hint', '1200x630')),
      ('opinion_editorial', 'thesis', 'Thesis', 'content', true, 2, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'heading', 'callout'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 250, 'image_dimension_hint', null)),
      ('opinion_editorial', 'body', 'Supporting Arguments', 'content', true, 3, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'quote', 'callout', 'list'), 'min_blocks', 2, 'max_blocks', null, 'word_limit_hint', 900, 'image_dimension_hint', null)),
      ('opinion_editorial', 'evidence', 'Evidence & Data', 'content', false, 4, jsonb_build_object('allowed_block_types', jsonb_build_array('quote', 'callout', 'paragraph', 'list'), 'min_blocks', 0, 'max_blocks', 6, 'word_limit_hint', 400, 'image_dimension_hint', null)),
      ('opinion_editorial', 'closing', 'Closing', 'content', true, 5, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'callout'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 220, 'image_dimension_hint', null)),

      ('case_study', 'hero_image', 'Hero Image', 'media', false, 1, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', 1, 'word_limit_hint', null, 'image_dimension_hint', '1200x630')),
      ('case_study', 'executive_summary', 'Executive Summary', 'content', true, 2, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'callout', 'list'), 'min_blocks', 1, 'max_blocks', 4, 'word_limit_hint', 300, 'image_dimension_hint', null)),
      ('case_study', 'challenge', 'The Challenge', 'content', true, 3, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'list'), 'min_blocks', 1, 'max_blocks', 5, 'word_limit_hint', 320, 'image_dimension_hint', null)),
      ('case_study', 'solution', 'The Solution', 'content', true, 4, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'list', 'callout'), 'min_blocks', 1, 'max_blocks', 8, 'word_limit_hint', 420, 'image_dimension_hint', null)),
      ('case_study', 'results', 'Results', 'content', true, 5, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'list', 'callout'), 'min_blocks', 1, 'max_blocks', 8, 'word_limit_hint', 420, 'image_dimension_hint', null)),
      ('case_study', 'results_media', 'Results Media', 'media', false, 6, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', null, 'word_limit_hint', null, 'image_dimension_hint', '1200x675')),
      ('case_study', 'testimonial', 'Testimonial', 'content', false, 7, jsonb_build_object('allowed_block_types', jsonb_build_array('quote', 'paragraph', 'callout'), 'min_blocks', 0, 'max_blocks', 2, 'word_limit_hint', 180, 'image_dimension_hint', null)),
      ('case_study', 'cta', 'Call to Action', 'content', false, 8, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'callout', 'list'), 'min_blocks', 0, 'max_blocks', 3, 'word_limit_hint', 180, 'image_dimension_hint', null)),

      ('product_spotlight', 'hero_image', 'Product Image', 'media', true, 1, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 1, 'max_blocks', 1, 'word_limit_hint', null, 'image_dimension_hint', '1200x1200')),
      ('product_spotlight', 'intro', 'Product Overview', 'content', true, 2, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'callout'), 'min_blocks', 1, 'max_blocks', 4, 'word_limit_hint', 260, 'image_dimension_hint', null)),
      ('product_spotlight', 'features', 'Feature Breakdown', 'content', true, 3, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'list', 'callout', 'quote'), 'min_blocks', 2, 'max_blocks', null, 'word_limit_hint', 900, 'image_dimension_hint', null)),
      ('product_spotlight', 'product_media', 'Product Images', 'media', false, 4, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', null, 'word_limit_hint', null, 'image_dimension_hint', '1200x1200')),
      ('product_spotlight', 'pricing_notes', 'Pricing & Availability', 'content', false, 5, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'callout', 'list'), 'min_blocks', 0, 'max_blocks', 4, 'word_limit_hint', 260, 'image_dimension_hint', null)),
      ('product_spotlight', 'verdict', 'Verdict', 'content', true, 6, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'callout'), 'min_blocks', 1, 'max_blocks', 3, 'word_limit_hint', 260, 'image_dimension_hint', null)),

      ('trend_news_summary', 'hero_image', 'Hero Image', 'media', false, 1, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', 1, 'word_limit_hint', null, 'image_dimension_hint', '1200x630')),
      ('trend_news_summary', 'headline_intro', 'Headline Summary', 'content', true, 2, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph'), 'min_blocks', 1, 'max_blocks', 1, 'word_limit_hint', 120, 'image_dimension_hint', null)),
      ('trend_news_summary', 'context', 'Background & Context', 'content', true, 3, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'list'), 'min_blocks', 1, 'max_blocks', 6, 'word_limit_hint', 320, 'image_dimension_hint', null)),
      ('trend_news_summary', 'key_points', 'Key Points', 'content', true, 4, jsonb_build_object('allowed_block_types', jsonb_build_array('list', 'callout', 'paragraph'), 'min_blocks', 1, 'max_blocks', 4, 'word_limit_hint', 240, 'image_dimension_hint', null)),
      ('trend_news_summary', 'analysis', 'Analysis', 'content', false, 5, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'heading', 'callout', 'quote'), 'min_blocks', 0, 'max_blocks', 4, 'word_limit_hint', 260, 'image_dimension_hint', null)),
      ('trend_news_summary', 'sources_note', 'Sources', 'content', false, 6, jsonb_build_object('allowed_block_types', jsonb_build_array('callout', 'paragraph', 'list'), 'min_blocks', 0, 'max_blocks', 3, 'word_limit_hint', 120, 'image_dimension_hint', null)),

      ('pillar_page', 'hero_image', 'Hero Image', 'media', false, 1, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', 1, 'word_limit_hint', null, 'image_dimension_hint', '1600x900')),
      ('pillar_page', 'exec_summary', 'Executive Summary', 'content', true, 2, jsonb_build_object('allowed_block_types', jsonb_build_array('paragraph', 'callout', 'list'), 'min_blocks', 1, 'max_blocks', 5, 'word_limit_hint', 350, 'image_dimension_hint', null)),
      ('pillar_page', 'toc', 'Table of Contents', 'content', false, 3, jsonb_build_object('allowed_block_types', jsonb_build_array('callout', 'list', 'paragraph'), 'min_blocks', 0, 'max_blocks', 1, 'word_limit_hint', 120, 'image_dimension_hint', null)),
      ('pillar_page', 'body', 'Main Content', 'content', true, 4, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'list', 'quote', 'callout'), 'min_blocks', 3, 'max_blocks', null, 'word_limit_hint', 4200, 'image_dimension_hint', null)),
      ('pillar_page', 'supporting_media', 'Supporting Media', 'media', false, 5, jsonb_build_object('allowed_block_types', jsonb_build_array('image'), 'min_blocks', 0, 'max_blocks', null, 'word_limit_hint', null, 'image_dimension_hint', '1200x675')),
      ('pillar_page', 'conclusion', 'Conclusion', 'content', true, 6, jsonb_build_object('allowed_block_types', jsonb_build_array('heading', 'paragraph', 'callout'), 'min_blocks', 1, 'max_blocks', 6, 'word_limit_hint', 420, 'image_dimension_hint', null))
  ) AS rows(
    layout_key,
    slot_key,
    slot_name,
    slot_type,
    is_required,
    display_order,
    slot_config
  )
),
target_layouts AS (
  SELECT l.id, l.layout_key
  FROM layouts l
  JOIN upserted_layouts u
    ON u.layout_key = l.layout_key
),
deleted_slots AS (
  DELETE FROM layout_slots ls
  USING target_layouts tl
  WHERE ls.layout_id = tl.id
  RETURNING ls.id
)
INSERT INTO layout_slots (
  layout_id,
  slot_key,
  slot_name,
  slot_type,
  is_required,
  display_order,
  slot_config,
  updated_at
)
SELECT
  tl.id,
  ss.slot_key,
  ss.slot_name,
  ss.slot_type,
  ss.is_required,
  ss.display_order,
  ss.slot_config,
  now()
FROM slot_seed ss
JOIN target_layouts tl
  ON tl.layout_key = ss.layout_key;

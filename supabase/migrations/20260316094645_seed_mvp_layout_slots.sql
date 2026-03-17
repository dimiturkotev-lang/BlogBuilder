-- Migration: seed_mvp_layout_slots
-- Seeds slot definitions for the 10 MVP layouts.
-- Safe to re-run: existing slot rows for these layout keys are replaced.

WITH slot_seed AS (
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
  SELECT id, layout_key
  FROM layouts
  WHERE layout_key IN (SELECT DISTINCT layout_key FROM slot_seed)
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

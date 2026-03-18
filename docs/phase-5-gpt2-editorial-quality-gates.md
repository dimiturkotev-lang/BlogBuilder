# Phase 5: GPT2 Editorial Quality Gates

## Purpose
Block structurally valid but editorially weak GPT2 drafts before persistence.
The gate runs after parse/normalization and before any `article_drafts` write.

## Hard Gates
Implemented in `packages/ingestion/src/validators/validate-gpt2-editorial-quality.ts`.
If any hard gate fails, ingestion returns `error_code = gpt2_editorial_quality_failed` and persists nothing.

Current hard rules:
- `intro_min_prose_words`: intro prose must be at least 90 words.
- `body_min_prose_words`: main body prose must be at least 520 words.
- `conclusion_min_prose_words`: conclusion prose must be at least 90 words.
- `body_min_narrative_blocks`: body must include at least 3 narrative blocks (`paragraph`/`quote`/`callout`).
- `body_max_list_word_share`: list words must be <= 45% of body words.
- `body_max_list_to_narrative_block_ratio`: list:narrative block ratio must be <= 1.0.

Comparison-style hard rules (applied when title/excerpt/headings indicate comparison intent):
- `comparison_min_markers_in_body`: body must contain at least 3 comparative reasoning markers.
- `comparison_min_verdict_markers_in_conclusion`: conclusion must include at least 2 verdict/synthesis markers.
- `comparison_min_recommendation_markers_in_conclusion`: conclusion must include at least 1 recommendation marker.

## Logging and Failure Visibility
On quality failure:
- persistence is blocked before DB writes
- ingestion returns a clear failure message with failed rule names
- failure details include per-rule expected/actual values and quality metrics
- `ingestion_validation_failed` is logged with `stage = editorial_quality` and failed rule metadata

## Prompt and Schema Support
Supporting generation nudges were tightened in:
- `packages/ai/src/prompts/gpt2-system.ts`
- `apps/site-a/lib/ai/gpt2-system.ts`
- `apps/site-a/lib/ai/gpt2-schema.ts`

These changes request:
- fuller intro/body/conclusion prose
- explicit comparison trade-off reasoning
- lower reliance on bullet-only core analysis
- stronger verdict/recommendation synthesis in conclusions

## Comparison Prompt Refinement (Incremental)
The comparison-writing guidance was further refined to reduce thin, template-like drafts.

What changed in prompt behavior:
- Comparison sections now explicitly require trade-off analysis by practical criteria, not feature-only summaries.
- Instructions now require "what differs -> why it matters -> who it is best for" reasoning in core body prose.
- Source usage now emphasizes synthesis across multiple sources, not isolated claim restatement.
- Prompt now explicitly asks for uncertainty handling when evidence is mixed, thin, or outdated.
- Conclusion instructions now require a direct recommendation, best-for segmentation, and caveats.
- Negative guidance explicitly discourages bullet-only analysis sections, repetitive "X is good for" patterns,
	generic verdict templates, and over-reliance on manufacturer claims without comparison context.

Why this should improve depth:
- It changes the writing objective from listing attributes to defending decisions.
- It increases pressure on narrative reasoning in intro/body/conclusion prose blocks.
- It makes evidence quality and uncertainty part of the expected output, which improves trustworthiness.
- It forces recommendation specificity, reducing generic endings.

Schema adjustment note:
- No contract or persistence-shape change was required for this step.
- Existing `body_structured` blocks already support richer prose; the main issue was instruction quality,
	not schema expressiveness.

## Weak vs Improved Comparison Writing (Short Examples)
Weak pattern (too template-like):
- "Product A has app alerts. Product B has app alerts too."
- "Product A is good for homes. Product B is good for apartments."
- "Both are solid choices depending on your needs."

Improved pattern (analysis + evidence):
- "Both products offer app alerts, but Source 2's latency tests show Product A's notifications arrive faster during
	low-signal conditions. That makes A the better fit for unattended properties where delayed alerts increase risk."
- "Product B's lower upfront price is offset by shorter battery replacement intervals (Source 4), so total upkeep is
	typically higher for high-traffic installations."
- "Recommendation: choose A for reliability-first remote monitoring; choose B for budget-first local installs where
	occasional alert lag is acceptable."

## Interaction With the Editorial Quality Validator
- Prompt updates are aligned with the same gate philosophy in
	`validate-gpt2-editorial-quality.ts`: substantive prose, lower list dominance,
	explicit comparison reasoning, and concrete verdict/recommendation signals.
- The prompt should increase first-pass acceptance rates by steering generation toward
	the evidence-backed narrative patterns that those hard gates already enforce.

## Threshold Tuning
Tune values in `DEFAULT_GPT2_EDITORIAL_QUALITY_THRESHOLDS` in the validator file.
Suggested process:
1. Capture a sample of accepted/rejected drafts from logs.
2. Adjust one threshold at a time.
3. Re-run GPT2 on a mixed topic set (comparison and non-comparison).
4. Keep thresholds that reduce thin-template passes without over-rejecting acceptable drafts.

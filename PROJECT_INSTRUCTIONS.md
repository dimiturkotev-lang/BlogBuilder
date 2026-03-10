# PROJECT_INSTRUCTIONS.md

## Project
Shelly Content Pipeline MVP

## Technical Goal
Build an internal system that:
- uses GPT 1 for research and briefing
- uses GPT 2 for article writing, SEO metadata, and image planning
- stores all content, assets, approvals, and publishing data in Supabase
- manages multiple websites from one admin panel
- uses predefined layouts to assemble blog posts
- publishes only approved content

## Core Technical Rules
- Supabase is the source of truth
- Supabase Storage holds assets for the MVP
- approved stored content is published, never raw GPT output
- content generation, approval, layout assembly, and publishing are separate concerns
- websites must be configuration-driven, not hardcoded
- layouts must be reusable and block-based
- the system must support scaling to more websites later

## GPT Integration Rules
- GPT 1 returns structured research data
- GPT 2 returns structured article data
- GPT outputs must be stored in backend-friendly format
- GPT contracts should stay compatible with Supabase entities
- localization is only triggered when explicitly requested

## Admin Panel Rules
The admin panel must support:
- content request creation
- draft review and editing
- approval workflow
- layout selection
- asset assignment
- preview
- publishing status tracking

## Layout Rules
- use predefined layouts only
- layouts are block-based, not freeform templates
- content must map into layout slots
- image placement must be slot-based
- final approval applies to the fully assembled version

## Publishing Rules
- publish only after final human approval
- publish from approved stored version
- store publish status, logs, timestamps, and published URL
- all website integrations must remain scalable

## Development Rules for Copilot
- keep implementation incremental
- do not redesign architecture without request
- prefer production-minded structure
- keep logic modular
- keep Supabase schema and app logic aligned
- avoid hardcoding values that should live in config or database
- preserve compatibility with future multi-site scaling
- preserve separation between content generation and publishing

## VS Code / MCP Context
- development is done in VS Code
- Supabase is connected through MCP
- use Supabase-aware workflows when working with schema, storage, and data operations
- keep backend structures compatible with future website expansion

## Current Focus
Build the project step by step.
Always work on the current technical task only.
Do not attempt to implement the whole system at once.

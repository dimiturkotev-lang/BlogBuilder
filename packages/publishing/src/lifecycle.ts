import type { PublishJobStatus } from './types.js'

export const ALLOWED_PUBLISH_JOB_TRANSITIONS: Record<PublishJobStatus, ReadonlyArray<PublishJobStatus>> = {
  queued: ['processing', 'canceled'],
  processing: ['published', 'failed', 'retry_scheduled', 'canceled'],
  retry_scheduled: ['queued', 'processing', 'canceled'],
  failed: ['retry_scheduled', 'canceled'],
  published: [],
  canceled: [],
}

export function canTransitionPublishJobStatus(
  from: PublishJobStatus,
  to: PublishJobStatus,
): boolean {
  if (from === to) return true
  return ALLOWED_PUBLISH_JOB_TRANSITIONS[from].includes(to)
}

/**
 * Utility: convert a Zod `ZodError` into a single, human-readable string
 * suitable for use as an `IngestionFailure.message`.
 *
 * Lists up to 5 field-level issues so the first hard-failure is always
 * clearly surfaced in logs and admin-panel error displays.
 */

import type { ZodError } from 'zod'

export function formatZodError(error: ZodError): string {
  const issues = error.issues.slice(0, 5)
  const lines = issues.map((issue) => {
    const path = issue.path.length ? issue.path.join('.') : '(root)'
    return `  [${path}] ${issue.message}`
  })
  const suffix = error.issues.length > 5 ? `\n  … and ${error.issues.length - 5} more issue(s).` : ''
  return `Payload failed structural validation:\n${lines.join('\n')}${suffix}`
}

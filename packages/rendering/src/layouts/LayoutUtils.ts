import type { SlotAssignment, SlotDefinition } from '../types/index.js'

/**
 * Resolve renderer slot order from the layout payload.
 * Falls back to display_order when slot_order is missing or incomplete.
 */
export function resolveSlotOrder(
  slotOrder: string[],
  slotDefinitions: SlotDefinition[]
): SlotDefinition[] {
  if (slotOrder.length > 0) {
    const ordered = slotOrder
      .map((key) => slotDefinitions.find((slot) => slot.slot_key === key))
      .filter((slot): slot is SlotDefinition => slot !== undefined)

    if (ordered.length > 0) return ordered
  }

  return [...slotDefinitions].sort((a, b) => a.display_order - b.display_order)
}

export function hasAssignments(
  slots: Record<string, SlotAssignment[]>,
  slotKey: string
): boolean {
  return (slots[slotKey] ?? []).length > 0
}

export function formatPublishedDate(iso: string, locale = 'en'): string {
  try {
    return new Date(iso).toLocaleDateString(locale, {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    })
  } catch {
    return new Date(iso).toLocaleDateString('en', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    })
  }
}

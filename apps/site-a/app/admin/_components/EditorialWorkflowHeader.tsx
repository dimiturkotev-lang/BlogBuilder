import Link from 'next/link'

export const EDITORIAL_WORKFLOW_STEPS = [
  'Request',
  'GPT1 Brief',
  'GPT2 Draft',
  'Translation',
  'Layout & Assets',
  'Preview',
  'Approval',
  'Publish',
] as const

export type EditorialWorkflowStep = (typeof EDITORIAL_WORKFLOW_STEPS)[number]

export interface EditorialWorkflowMetaChip {
  label: string
  tone?: 'neutral' | 'info' | 'warning' | 'success'
}

export type EditorialWorkflowNextAction =
  | {
      label: string
      href: string
    }
  | {
      label: string
      actionTarget: string
    }

export interface EditorialWorkflowHeaderProps {
  currentStep: EditorialWorkflowStep
  completionByStep?: Partial<Record<EditorialWorkflowStep, boolean>>
  nextAction: EditorialWorkflowNextAction
  metaChips?: EditorialWorkflowMetaChip[]
}

/**
 * Adoption notes:
 * - Pages should derive completion from existing page data (statuses/IDs), not local UI state.
 * - Use `currentStep` for page context and `completionByStep` only for known-complete steps.
 * - Keep CTA focused on the immediate next page/action for the editor.
 */

function getStepClassName({
  step,
  currentStep,
  completionByStep,
}: {
  step: EditorialWorkflowStep
  currentStep: EditorialWorkflowStep
  completionByStep: Partial<Record<EditorialWorkflowStep, boolean>>
}) {
  if (step === currentStep) return 'ewh-step ewh-step--current'
  if (completionByStep[step]) return 'ewh-step ewh-step--completed'
  return 'ewh-step ewh-step--upcoming'
}

export function EditorialWorkflowHeader({
  currentStep,
  completionByStep = {},
  nextAction,
  metaChips = [],
}: EditorialWorkflowHeaderProps) {
  return (
    <section className="ewh" aria-label="Editorial workflow progress">
      <div className="ewh__top">
        <div>
          <p className="ewh__eyebrow">Editorial Workflow</p>
          <h2 className="ewh__title">Current step: {currentStep}</h2>
        </div>

        {metaChips.length > 0 && (
          <div className="ewh__chips" aria-label="Workflow status details">
            {metaChips.map((chip) => (
              <span
                key={chip.label}
                className={`ewh-chip ewh-chip--${chip.tone ?? 'neutral'}`}
              >
                {chip.label}
              </span>
            ))}
          </div>
        )}
      </div>

      <ol className="ewh__steps" aria-label="Workflow steps">
        {EDITORIAL_WORKFLOW_STEPS.map((step, index) => (
          <li key={step} className={getStepClassName({ step, currentStep, completionByStep })}>
            <span className="ewh-step__index" aria-hidden>
              {index + 1}
            </span>
            <span className="ewh-step__label">{step}</span>
          </li>
        ))}
      </ol>

      <div className="ewh__cta">
        <p className="ewh__cta-label">Next recommended action</p>
        {'href' in nextAction ? (
          <Link href={nextAction.href} className="ewh__cta-link">
            {nextAction.label}
          </Link>
        ) : (
          <div className="ewh__cta-target">
            <span className="ewh__cta-text">{nextAction.label}</span>
            <span className="ewh__cta-hint">{nextAction.actionTarget}</span>
          </div>
        )}
      </div>

      <style>{`
        .ewh {
          margin-bottom: 1.2rem;
          padding: 0.95rem 1rem;
          border: 1px solid var(--shelly-color-border, #e0e0e0);
          border-radius: 8px;
          background: linear-gradient(180deg, #fafcff 0%, #ffffff 100%);
        }

        .ewh__top {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 0.75rem;
          flex-wrap: wrap;
          margin-bottom: 0.65rem;
        }

        .ewh__eyebrow {
          margin: 0;
          font-size: 0.68rem;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: #7a8598;
          font-weight: 700;
        }

        .ewh__title {
          margin: 0.15rem 0 0;
          font-size: 1rem;
          font-weight: 700;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .ewh__chips {
          display: flex;
          flex-wrap: wrap;
          gap: 0.35rem;
        }

        .ewh-chip {
          padding: 0.15rem 0.5rem;
          border-radius: 999px;
          font-size: 0.7rem;
          font-weight: 600;
          border: 1px solid transparent;
          white-space: nowrap;
        }

        .ewh-chip--neutral { background: #f5f5f5; color: #666; border-color: #ddd; }
        .ewh-chip--info { background: #e3f2fd; color: #1565c0; }
        .ewh-chip--warning { background: #fff8e1; color: #8d6e63; }
        .ewh-chip--success { background: #e8f5e9; color: #2e7d32; }

        .ewh__steps {
          margin: 0;
          padding: 0;
          list-style: none;
          display: grid;
          grid-template-columns: repeat(8, minmax(0, 1fr));
          gap: 0.45rem;
        }

        .ewh-step {
          display: flex;
          align-items: center;
          gap: 0.35rem;
          border-radius: 5px;
          border: 1px solid transparent;
          padding: 0.35rem 0.4rem;
          min-height: 2.1rem;
        }

        .ewh-step__index {
          width: 1.1rem;
          height: 1.1rem;
          border-radius: 999px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 0.66rem;
          font-weight: 700;
          flex-shrink: 0;
        }

        .ewh-step__label {
          font-size: 0.73rem;
          font-weight: 600;
          line-height: 1.25;
        }

        .ewh-step--completed {
          background: #eef8ef;
          border-color: #cce9cf;
        }
        .ewh-step--completed .ewh-step__index {
          background: #2e7d32;
          color: #fff;
        }
        .ewh-step--completed .ewh-step__label {
          color: #2b5f31;
        }

        .ewh-step--current {
          background: #eef3ff;
          border-color: #c7d4f8;
          box-shadow: inset 0 0 0 1px rgba(21, 88, 175, 0.08);
        }
        .ewh-step--current .ewh-step__index {
          background: #1558af;
          color: #fff;
        }
        .ewh-step--current .ewh-step__label {
          color: #0f3e79;
        }

        .ewh-step--upcoming {
          background: #f7f7f7;
          border-color: #e6e6e6;
        }
        .ewh-step--upcoming .ewh-step__index {
          background: #d5d8de;
          color: #5f6775;
        }
        .ewh-step--upcoming .ewh-step__label {
          color: #677082;
        }

        .ewh__cta {
          margin-top: 0.7rem;
          padding-top: 0.7rem;
          border-top: 1px solid #e8ebf2;
          display: flex;
          align-items: center;
          gap: 0.55rem;
          flex-wrap: wrap;
        }

        .ewh__cta-label {
          margin: 0;
          font-size: 0.72rem;
          color: #777;
          font-weight: 600;
        }

        .ewh__cta-link {
          display: inline-flex;
          align-items: center;
          padding: 0.33rem 0.68rem;
          border-radius: 4px;
          text-decoration: none;
          font-size: 0.78rem;
          font-weight: 700;
          color: #fff;
          background: var(--shelly-color-accent, #0066cc);
        }

        .ewh__cta-link:hover {
          background: #035ab3;
        }

        .ewh__cta-target {
          display: inline-flex;
          align-items: center;
          gap: 0.45rem;
          flex-wrap: wrap;
        }

        .ewh__cta-text {
          font-size: 0.78rem;
          font-weight: 700;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .ewh__cta-hint {
          font-size: 0.72rem;
          color: #666;
          padding: 0.16rem 0.4rem;
          border-radius: 4px;
          background: #f5f5f5;
        }

        @media (max-width: 1100px) {
          .ewh__steps {
            grid-template-columns: repeat(4, minmax(0, 1fr));
          }
        }

        @media (max-width: 780px) {
          .ewh__steps {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
      `}</style>
    </section>
  )
}

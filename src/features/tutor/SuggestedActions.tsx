import { Link } from 'react-router-dom'
import type { MessageKey } from '../../i18n/messages'
import { useI18n } from '../../i18n/useI18n'

interface StarterAction {
  labelKey: MessageKey
  startKey: MessageKey
}

// Product Bible 3.10. Each action starts the question in the box for the learner to finish.
// "Create a study plan" opens the Planner, where learners accept or build sessions; the Tutor
// does not plan for them.
const starters: StarterAction[] = [
  { labelKey: 'tutor.action.explain', startKey: 'tutor.action.explainStart' },
  { labelKey: 'tutor.action.study', startKey: 'tutor.action.studyStart' },
  { labelKey: 'tutor.action.quiz', startKey: 'tutor.action.quizStart' },
  { labelKey: 'tutor.action.mistake', startKey: 'tutor.action.mistakeStart' },
]

const chipClass =
  'inline-flex min-h-11 items-center rounded-full bg-white px-4 text-sm font-semibold text-indigo ring-2 ring-indigo/30 hover:bg-indigo/5 disabled:cursor-not-allowed disabled:opacity-60'

export function SuggestedActions({
  disabled,
  onStart,
}: {
  disabled: boolean
  onStart: (text: string) => void
}) {
  const { t } = useI18n()
  return (
    <section aria-labelledby="tutor-suggested" className="flex flex-col gap-2">
      <h2 id="tutor-suggested" className="text-sm font-semibold text-navy/80">
        {t('tutor.suggested')}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {starters.map((action) => (
          <li key={action.labelKey}>
            <button
              type="button"
              className={chipClass}
              disabled={disabled}
              onClick={() => onStart(t(action.startKey))}
            >
              {t(action.labelKey)}
            </button>
          </li>
        ))}
        <li>
          <Link to="/app/planner" className={chipClass}>
            {t('tutor.action.plan')}
          </Link>
        </li>
      </ul>
    </section>
  )
}

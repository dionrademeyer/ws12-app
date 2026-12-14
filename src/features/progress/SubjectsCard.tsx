import { Link } from 'react-router-dom'
import type { SubjectSummary } from '../../data/learner'
import type { SubjectStanding } from '../../domain/progress'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { buttonClass } from '../../ui/buttonClass'
import { Card } from '../../ui/Card'
import { Icon } from '../../ui/Icon'
import { ProgressBar } from '../../ui/ProgressBar'
import { practisePath } from './paths'

interface SubjectsCardProps {
  subjects: SubjectSummary[]
  standings: SubjectStanding[]
  onAddMark: (subjectId: string | null) => void
}

// Subject bars (Product Bible 3.9): the percentage, what it is based on, the target, and an
// action on any subject that needs attention.
export function SubjectsCard({ subjects, standings, onAddMark }: SubjectsCardProps) {
  const { t, language } = useI18n()

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{t('progress.subjects.title')}</h2>
        {subjects.length > 0 && (
          <Button variant="secondary" onClick={() => onAddMark(null)}>
            <Icon name="plus" className="h-5 w-5" />
            {t('progress.subjects.addMark')}
          </Button>
        )}
      </div>
      {subjects.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p>{t('progress.subjects.empty')}</p>
          <Link to="/app/profile" className={buttonClass('primary')}>
            {t('progress.subjects.editSubjects')}
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-navy/10">
          {subjects.map((subject) => {
            const standing = standings.find((entry) => entry.subjectId === subject.id)
            const name = subject.name[language]
            return (
              <li key={subject.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
                <SubjectRow
                  name={name}
                  standing={standing}
                  onAddMark={() => onAddMark(subject.id)}
                  practise={practisePath(subject.id)}
                />
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

interface SubjectRowProps {
  name: string
  standing: SubjectStanding | undefined
  onAddMark: () => void
  practise: string
}

function SubjectRow({ name, standing, onAddMark, practise }: SubjectRowProps) {
  const { t } = useI18n()
  const percent = standing?.percent ?? null
  const target = standing?.targetMark ?? null
  const basedOn =
    !standing || standing.source === 'none'
      ? null
      : standing.source === 'current'
        ? t('progress.subjects.basedOnCurrent')
        : standing.basedOn === 1
          ? t('progress.subjects.basedOnOne')
          : t('progress.subjects.basedOnMarks', { count: standing.basedOn })

  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="min-w-0 font-semibold break-words">{name}</h3>
        {percent !== null && <p className="shrink-0 text-xl font-extrabold">{percent}%</p>}
      </div>
      {percent !== null ? (
        <ProgressBar
          value={percent}
          max={100}
          label={t('progress.subjects.barLabel', { subject: name })}
          valueText={
            target === null
              ? t('progress.subjects.barValueNoTarget', { percent })
              : t('progress.subjects.barValue', { percent, target })
          }
        />
      ) : (
        <p className="text-sm text-navy/75">{t('progress.subjects.noMark')}</p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-navy/80">
        {basedOn && <span>{basedOn}</span>}
        <span>
          {target === null
            ? t('progress.subjects.noTarget')
            : t('progress.subjects.target', { target })}
        </span>
        {standing?.needsAttention && (
          <span className="rounded-full bg-red-50 px-3 py-0.5 font-semibold text-red-800 ring-1 ring-red-700/20">
            {t('progress.subjects.needsAttention')}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {standing?.needsAttention && (
          <Link to={practise} className={buttonClass('primary')}>
            {t('progress.attention.action', { subject: name })}
          </Link>
        )}
        {percent === null && (
          <Button
            variant="secondary"
            onClick={onAddMark}
            aria-label={t('progress.subjects.addMarkFor', { subject: name })}
          >
            {t('progress.subjects.addMark')}
          </Button>
        )}
      </div>
    </>
  )
}

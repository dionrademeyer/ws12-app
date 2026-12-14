import { lazy, Suspense, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { SubjectSummary } from '../../data/learner'
import type { ProgressSummary, SubjectMarkInput } from '../../data/progress'
import { useLearnerProfile } from '../../data/useLearnerProfile'
import { useRepositoryQuery } from '../../data/useRepositoryQuery'
import { useSession } from '../../auth/useSession'
import { overallProgress, subjectStanding, weakestSubject } from '../../domain/progress'
import { useI18n } from '../../i18n/useI18n'
import { buttonClass } from '../../ui/buttonClass'
import { Card } from '../../ui/Card'
import { formatDate } from '../../ui/formatDate'
import { Icon } from '../../ui/Icon'
import { LoadError, SkeletonLines } from '../../ui/LoadStates'
import { Notice } from '../../ui/Notice'
import { ProgressBar } from '../../ui/ProgressBar'
import { MarkForm } from './MarkForm'
import { practisePath } from './paths'
import { SubjectsCard } from './SubjectsCard'
import { useDuration } from './useDuration'

const ActivityCharts = lazy(() =>
  import('./ActivityCharts').then((module) => ({ default: module.ActivityCharts })),
)

function ProgressSkeleton() {
  const { t } = useI18n()
  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">{t('common.loading')}</span>
      {[0, 1, 2].map((index) => (
        <div
          key={index}
          className="h-36 animate-pulse rounded-3xl bg-navy/10 motion-reduce:animate-none"
        />
      ))}
    </div>
  )
}

function ChartsLoading() {
  const { t } = useI18n()
  return (
    <Card>
      <span className="sr-only">{t('progress.chart.loading')}</span>
      <SkeletonLines lines={4} />
    </Card>
  )
}

// Progress (Product Bible 3.9): "Where am I? What is improving? What needs attention?"
export function ProgressScreen() {
  const { t } = useI18n()
  const { repository } = useSession()
  const profile = useLearnerProfile()
  const progress = useRepositoryQuery((repo) => repo.getProgress())
  const [markFor, setMarkFor] = useState<{ subjectId: string | null } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const subjects = profile.status === 'ready' ? profile.profile.subjects : []

  function closeForm() {
    setMarkFor(null)
    requestAnimationFrame(() => headingRef.current?.focus())
  }

  async function saveMark(input: SubjectMarkInput) {
    if (!repository) return
    setMessage(null)
    await repository.addSubjectMark(input)
    // The mark is saved now; if the fresh numbers fail to load, the screen shows its own retry
    // rather than telling the learner the mark was not saved.
    setMessage(t('progress.mark.saved'))
    closeForm()
    try {
      progress.setData(await repository.getProgress())
    } catch {
      progress.retry()
    }
  }

  function openForm(subjectId: string | null) {
    setMessage(null)
    setMarkFor({ subjectId })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-navy">
          {t('nav.progress')}
        </h1>
        <p className="text-navy/80">{t('progress.intro')}</p>
      </div>
      {message && <Notice tone="success">{message}</Notice>}
      {progress.state.status === 'loading' && <ProgressSkeleton />}
      {progress.state.status === 'error' && (
        <LoadError message={t('progress.error')} onRetry={progress.retry} />
      )}
      {progress.state.status === 'ready' &&
        (markFor ? (
          <MarkForm
            subjects={subjects}
            initialSubjectId={markFor.subjectId}
            today={progress.state.data.today}
            onSave={saveMark}
            onCancel={closeForm}
          />
        ) : (
          <ProgressBody data={progress.state.data} subjects={subjects} onAddMark={openForm} />
        ))}
    </div>
  )
}

interface ProgressBodyProps {
  data: ProgressSummary
  subjects: SubjectSummary[]
  onAddMark: (subjectId: string | null) => void
}

function ProgressBody({ data, subjects, onAddMark }: ProgressBodyProps) {
  const { t, language } = useI18n()
  const duration = useDuration()
  const standings = data.subjects.map((subject) => subjectStanding(subject))
  const weakest = weakestSubject(standings)
  const weakestName = weakest
    ? subjects.find((subject) => subject.id === weakest.subjectId)?.name[language]
    : undefined
  const overall = overallProgress(data.week)
  const goalTotal = data.goals.active + data.goals.completed

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section
        aria-labelledby="progress-overall-title"
        className="on-dark flex flex-col gap-4 rounded-3xl bg-gradient-to-br from-navy to-indigo p-5 text-white shadow-md sm:p-6 lg:col-span-2"
      >
        <h2 id="progress-overall-title" className="text-sm font-bold tracking-[0.12em] uppercase">
          {t('progress.overall.title')}
        </h2>
        {overall === null ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-xl font-bold">{t('progress.overall.none')}</p>
            <Link to="/app/planner" className={buttonClass('gold')}>
              {t('progress.overall.plan')}
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-4xl font-extrabold text-gold">{overall}%</p>
            <p className="font-medium">
              {t('progress.overall.tasks', {
                done: data.week.tasksDone,
                planned: data.week.tasksPlanned,
              })}
            </p>
            <div className="rounded-full bg-white/20">
              <ProgressBar
                value={overall}
                max={100}
                label={t('progress.overall.label')}
                valueText={t('progress.overall.tasks', {
                  done: data.week.tasksDone,
                  planned: data.week.tasksPlanned,
                })}
              />
            </div>
          </div>
        )}
        {weakest && weakestName && weakest.percent !== null && weakest.targetMark !== null && (
          <div className="flex flex-col items-start gap-3 rounded-2xl bg-white/10 p-4">
            <p className="text-lg font-bold">
              {t('progress.attention.title', { subject: weakestName })}
            </p>
            <p className="text-white/90">
              {t('progress.attention.body', {
                subject: weakestName,
                percent: weakest.percent,
                gap: Math.round(weakest.gap ?? 0),
                target: weakest.targetMark,
              })}
            </p>
            <Link to={practisePath(weakest.subjectId)} className={buttonClass('gold')}>
              {t('progress.attention.action', { subject: weakestName })}
            </Link>
          </div>
        )}
      </section>

      {!data.hasActivity ? (
        <Card className="flex flex-col items-start gap-3 lg:col-span-2">
          <h2 className="text-lg font-bold">{t('progress.empty.title')}</h2>
          <p>{t('progress.empty.body')}</p>
          <Link to="/app/planner" className={buttonClass('primary')}>
            {t('progress.empty.action')}
          </Link>
        </Card>
      ) : (
        <Card className="flex flex-col gap-4 lg:col-span-2">
          <h2 className="text-lg font-bold">{t('progress.stats.title')}</h2>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Stat label={t('progress.stats.weekTime')}>{duration(data.week.minutes)}</Stat>
            <Stat
              label={t('progress.stats.monthTime')}
              detail={
                data.month.studyDays === 1
                  ? t('progress.stats.monthOneDay')
                  : t('progress.stats.monthDays', { days: data.month.studyDays })
              }
            >
              {duration(data.month.minutes)}
            </Stat>
            <Stat label={t('progress.stats.tasks')}>{String(data.week.tasksDone)}</Stat>
            <Stat label={t('progress.stats.sessions')}>
              {t('progress.stats.ofPlanned', {
                done: data.week.sessionsDone,
                planned: data.week.sessionsPlanned,
              })}
            </Stat>
            <Stat label={t('progress.stats.streak')}>{dayCount(data.streak.current, t)}</Stat>
            <Stat label={t('progress.stats.longest')}>{dayCount(data.streak.longest, t)}</Stat>
          </dl>
        </Card>
      )}

      <div className="lg:col-span-2">
        <SubjectsCard subjects={subjects} standings={standings} onAddMark={onAddMark} />
      </div>

      {data.hasActivity && (
        <Suspense fallback={<ChartsLoading />}>
          <ActivityCharts weekDays={data.weekDays} monthDays={data.monthDays} today={data.today} />
        </Suspense>
      )}

      <Card className="flex flex-col items-start gap-3">
        <h2 className="text-lg font-bold">{t('progress.goals.title')}</h2>
        {goalTotal === 0 ? (
          <p>{t('progress.goals.empty')}</p>
        ) : (
          <>
            <p className="font-medium">
              {t('progress.goals.value', { completed: data.goals.completed, total: goalTotal })}
            </p>
            <ProgressBar
              value={data.goals.completed}
              max={goalTotal}
              label={t('progress.goals.label')}
              valueText={t('progress.goals.value', {
                completed: data.goals.completed,
                total: goalTotal,
              })}
            />
          </>
        )}
        <Link to="/app/goals" className={buttonClass('secondary')}>
          {t('progress.goals.action')}
        </Link>
      </Card>

      <Card className="flex flex-col items-start gap-3">
        <h2 className="text-lg font-bold">{t('progress.lessons.title')}</h2>
        <p className="font-medium">
          {t('progress.lessons.value', {
            completed: data.lessons.completed,
            total: data.lessons.total,
          })}
        </p>
        <ProgressBar
          value={data.lessons.completed}
          max={data.lessons.total}
          label={t('progress.lessons.label')}
          valueText={t('progress.lessons.value', {
            completed: data.lessons.completed,
            total: data.lessons.total,
          })}
        />
        <Link to="/app/journey" className={buttonClass('secondary')}>
          {t('progress.lessons.action')}
        </Link>
      </Card>

      <Card className="flex flex-col gap-2 lg:col-span-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Icon name="check" className="h-5 w-5 text-indigo" />
          {t('progress.assessments.title')}
        </h2>
        {data.assessments.length === 0 ? (
          <p>{t('progress.assessments.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {data.assessments.map((entry) => (
              <li key={entry.questionnaireId}>
                {t('progress.assessments.latest', {
                  date: formatDate(entry.completedOn, language),
                })}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function dayCount(days: number, t: ReturnType<typeof useI18n>['t']): string {
  return days === 1 ? t('progress.stats.oneDay') : t('progress.stats.days', { days })
}

function Stat({
  label,
  detail,
  children,
}: {
  label: string
  detail?: string
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-2xl bg-mist p-3 ring-1 ring-navy/5">
      <dt className="text-sm font-medium text-navy/80">{label}</dt>
      <dd className="text-xl font-extrabold break-words">{children}</dd>
      {detail && <dd className="text-sm text-navy/75">{detail}</dd>}
    </div>
  )
}

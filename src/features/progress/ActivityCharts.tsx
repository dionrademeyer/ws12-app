import type { DayMinutes } from '../../data/progress'
import type { Language } from '../../domain/language'
import { barHeight, chartSummary } from '../../domain/progress'
import { useI18n } from '../../i18n/useI18n'
import { Card } from '../../ui/Card'
import { formatDayLabel, formatMonth } from '../../ui/formatDate'
import { useDuration } from './useDuration'

const locales: Record<Language, string> = { en: 'en-ZA', af: 'af-ZA' }

function weekdayShort(day: string, language: Language): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(locales[language], {
    weekday: 'short',
    timeZone: 'UTC',
  })
}

interface ActivityChartsProps {
  weekDays: DayMinutes[]
  monthDays: DayMinutes[]
  today: string
}

// The weekly and monthly study charts (Product Bible 3.9): simple bars from real activity, with
// a text summary for screen readers. Loaded on its own so the rest of the screen comes first.
export function ActivityCharts({ weekDays, monthDays, today }: ActivityChartsProps) {
  const { t, language } = useI18n()
  return (
    <>
      <ChartCard
        id="progress-week-chart"
        title={t('progress.week.title')}
        days={weekDays}
        today={today}
        label={(day) => weekdayShort(day, language)}
        listDays
      />
      <ChartCard
        id="progress-month-chart"
        title={t('progress.month.title', { month: formatMonth(today.slice(0, 7), language) })}
        days={monthDays}
        today={today}
        label={(day) => String(Number(day.slice(8, 10)))}
        labelEvery={7}
      />
    </>
  )
}

interface ChartCardProps {
  id: string
  title: string
  days: DayMinutes[]
  today: string
  label: (day: string) => string
  // Show every nth label (counted from the first day), for long charts.
  labelEvery?: number
  // Also list each day's time for screen readers (short charts only).
  listDays?: boolean
}

function ChartCard({ id, title, days, today, label, labelEvery = 1, listDays }: ChartCardProps) {
  const { t, language } = useI18n()
  const duration = useDuration()
  const summary = chartSummary(days)
  const summaryText =
    summary.activeDays === 0
      ? t('progress.chart.empty')
      : summary.total === 0
        ? t('progress.chart.summaryNoTime', { days: summary.activeDays })
        : summary.activeDays === 1 && summary.best
          ? t('progress.chart.summaryOne', {
              total: duration(summary.total),
              best: formatDayLabel(summary.best.on, language),
            })
          : t('progress.chart.summary', {
              total: duration(summary.total),
              days: summary.activeDays,
              best: summary.best ? formatDayLabel(summary.best.on, language) : '',
              bestTime: summary.best ? duration(summary.best.minutes) : '',
            })

  return (
    <Card className="flex flex-col gap-3">
      <h2 id={`${id}-title`} className="text-lg font-bold">
        {title}
      </h2>
      <p id={`${id}-summary`} className="text-sm text-navy/80">
        {summaryText}
      </p>
      <div
        aria-hidden="true"
        className="flex h-32 items-end gap-[3px] border-b border-navy/15 sm:gap-1"
      >
        {days.map((day) => (
          <div key={day.on} className="flex h-full min-w-0 flex-1 items-end">
            <div
              data-day={day.on}
              className={`w-full rounded-t-md ${
                day.on === today ? 'bg-gold' : day.on > today ? 'bg-navy/5' : 'bg-indigo'
              }`}
              style={{ height: `${barHeight(day.minutes, summary.scaleMax)}%` }}
            />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="flex gap-[3px] text-xs text-navy/75 sm:gap-1">
        {days.map((day, index) => (
          <span key={day.on} className="min-w-0 flex-1 text-center">
            {index % labelEvery === 0 ? label(day.on) : ''}
          </span>
        ))}
      </div>
      {listDays && (
        <ul className="sr-only">
          {days.map((day) => (
            <li key={day.on}>
              {t('progress.chart.dayValue', {
                day: formatDayLabel(day.on, language),
                time: duration(day.minutes),
              })}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

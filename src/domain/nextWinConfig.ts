// Thresholds for Your Next Win (Product Bible 7.3), kept in one place so they can be tuned
// with the recommendations log without touching the rules.

export interface NextWinConfig {
  readonly timeZone: string
  readonly lessonNudgeFromWeekday: number
  readonly attentionGapPoints: number
  readonly practiceGapDays: number
  readonly examPracticeGapDays: number
  readonly droppedFromWeekday: number
  readonly droppedMinLastWeekMinutes: number
  readonly droppedShare: number
  readonly practiceSessionMinutes: number
  readonly recentMarksCount: number
  readonly goalDeadlineWindowDays: number
  readonly streakRiskFromHour: number
  readonly examWindowDays: number
}

export const nextWinConfig: NextWinConfig = {
  // Days are counted in South African time (Product Bible chapter 6).
  timeZone: 'Africa/Johannesburg',
  // Rule 3: the weekly lesson nudge starts on this weekday (1 is Monday, 4 is Thursday).
  lessonNudgeFromWeekday: 4,
  // Rule 4: a subject needs attention when it is at least this many points below its target.
  attentionGapPoints: 10,
  // Rule 4: and it has not been practised for at least this many days.
  practiceGapDays: 7,
  // Rule 4: or this many days when an exam starts within examWindowDays.
  examPracticeGapDays: 3,
  // Rule 4, practice dropped: checked from this weekday (3 is Wednesday), so Monday's empty
  // week does not count as a drop.
  droppedFromWeekday: 3,
  // Rule 4, practice dropped: only subjects with at least this many minutes on the same days
  // last week.
  droppedMinLastWeekMinutes: 60,
  // Rule 4, practice dropped: this week is below this share of last week (0.5 is half).
  droppedShare: 0.5,
  // Rule 4: the suggested session length in minutes.
  practiceSessionMinutes: 20,
  // Product Bible 3.9: a subject percentage is the average of this many recent marks.
  recentMarksCount: 3,
  // Rule 5: goals with a deadline within this many days are checked.
  goalDeadlineWindowDays: 14,
  // Rule 6: the streak counts as at risk from this hour, local time.
  streakRiskFromHour: 17,
  // Rule 7: exams within this many days get the preparation plan nudge.
  examWindowDays: 30,
}

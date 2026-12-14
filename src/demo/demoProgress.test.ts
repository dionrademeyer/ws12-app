import { describe, expect, it } from 'vitest'
import { AppError } from '../data/errors'
import { createDemoRepository } from './demoRepository'

// Wednesday 10 March 2027, 12:00 in South Africa.
const now = () => new Date('2027-03-10T12:00:00+02:00')

async function codeOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise
    return null
  } catch (error) {
    return error instanceof AppError ? error.code : 'unexpected'
  }
}

describe('demo progress', () => {
  it('agrees with the demo planner, tasks and streak', async () => {
    const demo = createDemoRepository(now)
    const progress = await demo.getProgress()
    expect(progress.today).toBe('2027-03-10')
    expect(progress.weekStart).toBe('2027-03-08')
    expect(progress.monthDays).toHaveLength(31)
    expect(progress.hasActivity).toBe(true)
    // Completed sessions on the four days before today, 45 minutes each.
    expect(progress.weekDays.map((day) => day.minutes)).toEqual([45, 45, 0, 0, 0, 0, 0])
    expect(progress.month).toEqual({ minutes: 180, studyDays: 4 })
    expect(progress.week).toMatchObject({ tasksPlanned: 4, tasksDone: 0, minutes: 90 })
    expect(progress.streak).toEqual({ current: 4, longest: 9 })
    expect(progress.goals).toEqual({ active: 4, completed: 0 })

    await demo.completeTask('demo-task-1', true)
    const after = await demo.getProgress()
    expect(after.weekDays[2]).toEqual({ on: '2027-03-10', minutes: 90 })
    expect(after.week.tasksDone).toBe(1)
    expect(after.streak.current).toBe(5)
    const maths = after.subjects.find((subject) => subject.subjectId === 'demo-subject-math')!
    expect(maths.lastPracticeOn).toBe('2027-03-10')
  })

  it('keeps marks newest first and checks them like the server', async () => {
    const demo = createDemoRepository(now)
    const before = await demo.getProgress()
    const physics = before.subjects.find((subject) => subject.subjectId === 'demo-subject-phsc')!
    expect(physics.recentMarks).toEqual([52, 54])

    await demo.addSubjectMark({
      subjectId: 'demo-subject-phsc',
      mark: 63,
      kind: 'test',
      recordedOn: '2027-03-10',
    })
    const after = await demo.getProgress()
    expect(
      after.subjects.find((subject) => subject.subjectId === 'demo-subject-phsc')!.recentMarks,
    ).toEqual([63, 52, 54])

    for (const input of [
      { subjectId: 'demo-subject-hist', mark: 50, recordedOn: '2027-03-10' },
      { subjectId: 'demo-subject-math', mark: 101, recordedOn: '2027-03-10' },
      { subjectId: 'demo-subject-math', mark: 50, recordedOn: '2027-03-11' },
      { subjectId: 'demo-subject-math', mark: 50, recordedOn: '2025-03-09' },
    ]) {
      expect(await codeOf(demo.addSubjectMark({ ...input, kind: 'test' }))).toBe('invalid_input')
    }
  })

  it("gives Thabo's week as the sample parent summary, with suggested activities as keys", async () => {
    const demo = createDemoRepository(now)
    const summary = await demo.getParentWeeklySummary('demo-thabo-mokoena')
    expect(summary).toMatchObject({
      firstName: 'Thabo',
      weekStart: '2027-03-08',
      weekEnd: '2027-03-14',
      studyDays: [true, true, false, false, false, false, false],
      minutes: 90,
      nextExam: { kind: 'trial' },
    })
    expect(await codeOf(demo.getParentWeeklySummary('someone-else'))).toBe('not_allowed')
    expect(await codeOf(demo.getParentWeeklySummary('demo-thabo-mokoena', '2027-03-09'))).toBe(
      'invalid_input',
    )
  })

  it('never records analytics', async () => {
    await expect(
      createDemoRepository(now).trackEvent({ name: 'ai_tutor_opened' }),
    ).resolves.toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { createDemoRepository } from './demoRepository'

// Monday 30 November 2026, 10:00 in South Africa.
const monday = () => new Date('2026-11-30T08:00:00Z')

describe('demo repository: dashboard', () => {
  it("gives Thabo's countdown, a four day streak and today's plan", async () => {
    const repository = createDemoRepository(monday)
    const summary = await repository.getDashboardSummary()
    expect(summary.today).toBe('2026-11-30')
    expect(summary.nextExam).toEqual({ kind: 'trial', on: '2027-08-23', days: 266 })
    expect(summary.finalExam).toEqual({ kind: 'final', on: '2027-10-25', days: 329 })
    expect(summary.streak.current).toBe(4)
    expect(summary.streak.lastActiveOn).toBe('2026-11-29')
    // Monday is the first dot, and nothing is done yet this Monday.
    expect(summary.streak.week).toEqual([false, false, false, false, false, false, false])
    expect(summary.tasksToday).toBe(4)
    expect(summary.tasksDoneToday).toBe(0)
    expect(summary.unreadNotifications).toBe(2)
  })

  it('reaches the five day milestone on the first tick of the day only', async () => {
    const repository = createDemoRepository(monday)
    const first = await repository.completeTask('demo-task-1', true)
    expect(first.milestone).toBe(5)
    expect(first.streak.current).toBe(5)
    expect(first.tasksDoneToday).toBe(1)
    const second = await repository.completeTask('demo-task-2', true)
    expect(second.milestone).toBeNull()
    const summary = await repository.getDashboardSummary()
    expect(summary.streak.week[0]).toBe(true)
  })

  it("unticking the day's only task removes today's activity again", async () => {
    const repository = createDemoRepository(monday)
    await repository.completeTask('demo-task-1', true)
    const undone = await repository.completeTask('demo-task-1', false)
    expect(undone.completedAt).toBeNull()
    expect(undone.streak.current).toBe(4)
    expect(undone.streak.lastActiveOn).toBe('2026-11-29')
  })

  it('adds, edits and deletes tasks in memory and checks the fields', async () => {
    const repository = createDemoRepository(monday)
    const added = await repository.addTask('2026-11-30', {
      title: ' Revise ',
      subjectId: null,
      startTime: null,
      endTime: '10:00',
    })
    expect(added).toMatchObject({ title: 'Revise', endTime: null, completedAt: null })
    await repository.updateTask(added.id, {
      title: 'Revise notes',
      subjectId: null,
      startTime: '18:00',
      endTime: '19:00',
    })
    expect((await repository.listTasks('2026-11-30')).at(-1)?.title).toBe('Revise notes')
    await expect(
      repository.updateTask(added.id, {
        title: 'x',
        subjectId: null,
        startTime: '18:00',
        endTime: '17:00',
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' })
    await repository.deleteTask(added.id)
    expect(await repository.listTasks('2026-11-30')).toHaveLength(4)
    await expect(repository.deleteTask('missing')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('shows the exam countdown from the edited profile', async () => {
    const repository = createDemoRepository(monday)
    const profile = await repository.getProfile()
    await repository.updateProfile({
      firstName: profile.firstName,
      grade: 12,
      province: 'GP',
      schoolId: null,
      schoolNameOther: null,
      subjects: [],
      examDates: { trial: null, final: null },
    })
    const summary = await repository.getDashboardSummary()
    expect(summary.nextExam).toBeNull()
    expect(summary.finalExam).toBeNull()
  })

  it('serves a tip that is visibly demo data, in the language asked for', async () => {
    const repository = createDemoRepository(monday)
    expect((await repository.getTipOfTheDay('en'))?.text).toMatch(/^Sample tip for the demo/)
    expect((await repository.getTipOfTheDay('af'))?.text).toMatch(/^Voorbeeldwenk vir die demo/)
  })

  it('marks notifications read one at a time and all at once', async () => {
    const repository = createDemoRepository(monday)
    const [first] = await repository.listNotifications()
    await repository.markNotificationRead(first!.id)
    expect(await repository.getUnreadNotificationCount()).toBe(1)
    expect(await repository.markAllNotificationsRead()).toBe(1)
    expect(await repository.getUnreadNotificationCount()).toBe(0)
    await expect(repository.markNotificationRead('missing')).rejects.toMatchObject({
      code: 'not_found',
    })
  })
})

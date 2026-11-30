import { describe, expect, it } from 'vitest'
import { fakeClient } from '../test/fakeSupabaseClient'
import { createSupabaseRepository } from './supabaseRepository'

const user = { id: 'user-1', email: 'a@example.com', emailVerified: true }

const summaryRow = {
  today: '2026-11-30',
  next_exam_kind: 'trial',
  next_exam_on: '2027-08-23',
  days_to_next_exam: 266,
  final_exam_on: '2027-10-25',
  days_to_final_exam: 329,
  current_streak: 4,
  longest_streak: 9,
  last_active_on: '2026-11-29',
  week_activity: [true, false, null, false, false, false, false],
  tasks_today: 3,
  tasks_done_today: 1,
  unread_notifications: 12,
}

const taskRow = {
  id: 'task-1',
  title: 'Past paper',
  due_on: '2026-11-30',
  subject_id: 'subject-math',
  start_time: '09:00:00',
  end_time: '10:30:00',
  completed_at: null,
}

describe('Supabase repository: dashboard', () => {
  it('maps my_dashboard_summary, including the exam countdown and the week dots', async () => {
    const { client, raw } = fakeClient({ rpc: () => ({ data: [summaryRow], error: null }) })
    const summary = await createSupabaseRepository(client, user).getDashboardSummary()
    expect(raw.rpc).toHaveBeenCalledWith('my_dashboard_summary', undefined)
    expect(summary).toEqual({
      today: '2026-11-30',
      nextExam: { kind: 'trial', on: '2027-08-23', days: 266 },
      finalExam: { kind: 'final', on: '2027-10-25', days: 329 },
      streak: {
        current: 4,
        longest: 9,
        lastActiveOn: '2026-11-29',
        week: [true, false, false, false, false, false, false],
      },
      tasksToday: 3,
      tasksDoneToday: 1,
      unreadNotifications: 12,
    })
  })

  it('gives no exam when the summary has no date set', async () => {
    const { client } = fakeClient({
      rpc: () => ({
        data: [
          {
            ...summaryRow,
            next_exam_kind: null,
            next_exam_on: null,
            days_to_next_exam: null,
            final_exam_on: null,
            days_to_final_exam: null,
            week_activity: null,
          },
        ],
        error: null,
      }),
    })
    const summary = await createSupabaseRepository(client, user).getDashboardSummary()
    expect(summary.nextExam).toBeNull()
    expect(summary.finalExam).toBeNull()
    expect(summary.streak.week).toEqual([false, false, false, false, false, false, false])
  })

  it("lists only the caller's tasks due on the given day, with short times", async () => {
    const { client, calls } = fakeClient({
      tables: { study_tasks: { data: [taskRow], error: null } },
    })
    const tasks = await createSupabaseRepository(client, user).listTasks('2026-11-30')
    expect(tasks).toEqual([
      {
        id: 'task-1',
        title: 'Past paper',
        dueOn: '2026-11-30',
        subjectId: 'subject-math',
        startTime: '09:00',
        endTime: '10:30',
        completedAt: null,
      },
    ])
    expect(calls).toContainEqual({
      table: 'study_tasks',
      method: 'eq',
      args: ['learner_id', 'user-1'],
    })
    expect(calls).toContainEqual({
      table: 'study_tasks',
      method: 'eq',
      args: ['due_on', '2026-11-30'],
    })
  })

  it('adds and edits a task with only the fields the contract allows', async () => {
    const { client, calls } = fakeClient({
      tables: { study_tasks: { data: taskRow, error: null } },
    })
    const repository = createSupabaseRepository(client, user)
    await repository.addTask('2026-11-30', {
      title: '  Past paper ',
      subjectId: 'subject-math',
      startTime: '09:00',
      endTime: '10:30',
    })
    await repository.updateTask('task-1', {
      title: 'Past paper',
      subjectId: null,
      startTime: null,
      endTime: '10:30',
    })
    const insert = calls.find((call) => call.method === 'insert')
    expect(insert?.args[0]).toEqual({
      learner_id: 'user-1',
      due_on: '2026-11-30',
      title: 'Past paper',
      subject_id: 'subject-math',
      start_time: '09:00',
      end_time: '10:30',
    })
    const update = calls.find((call) => call.method === 'update')
    // No start time means no end time; completed_at is never written directly.
    expect(update?.args[0]).toEqual({
      title: 'Past paper',
      subject_id: null,
      start_time: null,
      end_time: null,
    })
    expect(calls).toContainEqual({ table: 'study_tasks', method: 'eq', args: ['id', 'task-1'] })
    const written = calls
      .filter((call) => call.method === 'insert' || call.method === 'update')
      .map((call) => Object.keys(call.args[0] as object))
      .flat()
    expect(written).not.toContain('completed_at')
  })

  it("deletes only the caller's task", async () => {
    const { client, calls } = fakeClient({})
    await createSupabaseRepository(client, user).deleteTask('task-1')
    expect(calls.map((call) => [call.method, ...call.args])).toEqual([
      ['delete'],
      ['eq', 'id', 'task-1'],
      ['eq', 'learner_id', 'user-1'],
    ])
  })

  it('ticks and unticks through complete_study_task and returns the milestone', async () => {
    const { client, raw } = fakeClient({
      rpc: (_fn, args) => ({
        data: [
          {
            task_id: 'task-1',
            completed_at: (args as { p_done: boolean }).p_done ? '2026-11-30T08:00:00Z' : null,
            current_streak: 5,
            longest_streak: 9,
            last_active_on: '2026-11-30',
            milestone: (args as { p_done: boolean }).p_done ? 5 : null,
            tasks_today: 4,
            tasks_done_today: 2,
          },
        ],
        error: null,
      }),
    })
    const repository = createSupabaseRepository(client, user)
    expect(await repository.completeTask('task-1', true)).toEqual({
      taskId: 'task-1',
      completedAt: '2026-11-30T08:00:00Z',
      streak: { current: 5, longest: 9, lastActiveOn: '2026-11-30' },
      milestone: 5,
      tasksToday: 4,
      tasksDoneToday: 2,
    })
    expect((await repository.completeTask('task-1', false)).milestone).toBeNull()
    expect(raw.rpc.mock.calls).toEqual([
      ['complete_study_task', { p_task_id: 'task-1', p_done: true }],
      ['complete_study_task', { p_task_id: 'task-1', p_done: false }],
    ])
  })

  it('passes on not_allowed when an untick is refused', async () => {
    const { client } = fakeClient({
      rpc: () => ({ data: null, error: { message: 'not_allowed', code: 'P0001' } }),
    })
    await expect(
      createSupabaseRepository(client, user).completeTask('task-1', false),
    ).rejects.toMatchObject({ code: 'not_allowed' })
  })

  it('maps a check constraint failure on a task write to invalid_input', async () => {
    const { client } = fakeClient({
      tables: { study_tasks: { data: null, error: { message: 'violates check', code: '23514' } } },
    })
    await expect(
      createSupabaseRepository(client, user).addTask('2026-11-30', {
        title: 'x',
        subjectId: null,
        startTime: '10:00',
        endTime: '09:00',
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' })
  })

  it('reads the tip of the day, and null when there is none', async () => {
    let rows: unknown = [
      { tip_id: 'tip-1', tip_text: 'Text from the tips table', language: 'en', content_id: null },
    ]
    const { client, raw } = fakeClient({ rpc: () => ({ data: rows, error: null }) })
    const repository = createSupabaseRepository(client, user)
    expect(await repository.getTipOfTheDay('af')).toEqual({
      id: 'tip-1',
      text: 'Text from the tips table',
      language: 'en',
      contentId: null,
    })
    expect(raw.rpc).toHaveBeenCalledWith('tip_of_the_day', undefined)
    rows = []
    expect(await repository.getTipOfTheDay('en')).toBeNull()
  })
})

describe('Supabase repository: notifications', () => {
  it('calls the notification functions with the contract argument names', async () => {
    const { client, raw } = fakeClient({
      rpc: (fn) => {
        if (fn === 'unread_notification_count') return { data: 3, error: null }
        if (fn === 'mark_all_notifications_read') return { data: 3, error: null }
        return { data: null, error: null }
      },
    })
    const repository = createSupabaseRepository(client, user)
    expect(await repository.getUnreadNotificationCount()).toBe(3)
    await repository.markNotificationRead('note-1')
    expect(await repository.markAllNotificationsRead()).toBe(3)
    expect(raw.rpc.mock.calls).toEqual([
      ['unread_notification_count', undefined],
      ['mark_notification_read', { p_notification_id: 'note-1' }],
      ['mark_all_notifications_read', undefined],
    ])
  })

  it("lists the caller's notifications newest first and keeps only simple params", async () => {
    const { client, calls } = fakeClient({
      tables: {
        notifications: {
          data: [
            {
              id: 'note-1',
              type: 'exam_countdown',
              title_key: 'notification.trialCountdown',
              params: { days: 30, nested: { a: 1 }, kind: 'trial' },
              link: '/app/profile',
              read_at: null,
              created_at: '2026-11-30T05:00:00Z',
            },
          ],
          error: null,
        },
      },
    })
    const list = await createSupabaseRepository(client, user).listNotifications()
    expect(list).toEqual([
      {
        id: 'note-1',
        type: 'exam_countdown',
        titleKey: 'notification.trialCountdown',
        params: { days: 30, kind: 'trial' },
        link: '/app/profile',
        readAt: null,
        createdAt: '2026-11-30T05:00:00Z',
      },
    ])
    expect(calls).toContainEqual({
      table: 'notifications',
      method: 'eq',
      args: ['user_id', 'user-1'],
    })
    expect(calls).toContainEqual({
      table: 'notifications',
      method: 'order',
      args: ['created_at', { ascending: false }],
    })
  })
})

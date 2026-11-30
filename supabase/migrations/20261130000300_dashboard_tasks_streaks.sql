-- Sprint 3 dashboard data (Product Bible 3.5, 3.15 and 5.4, docs/api-contract.md): study tasks
-- that save, a streak from real activity, Tip of the Day, the notification badge and the exam
-- countdown.
--
-- Days are South African days: every "today" below is the date in Africa/Johannesburg, because
-- the schema keeps no per-learner time zone (Product Bible 6.1).
--
-- Privileges: every function created here is revoked from public, anon and authenticated at
-- the end of this file, and granted to authenticated only when the app calls it. Add any new
-- grant to the expected list in supabase/tests/rls.test.ts.

-- ---------------------------------------------------------------------------
-- study_activity is the source of truth for streaks, so only the server writes it
-- ---------------------------------------------------------------------------

-- Until now a learner could insert activity for any day, which would let a client invent a
-- streak. Activity is now written by database functions from real actions (completing a task;
-- sessions and lessons will follow in Sprint 4). Learners still read their own rows.
drop policy study_activity_insert_own on public.study_activity;
drop policy study_activity_update_own on public.study_activity;
drop policy study_activity_delete_own on public.study_activity;
revoke insert, update, delete on public.study_activity from authenticated;

-- ---------------------------------------------------------------------------
-- study_tasks: learners create, edit and delete their own tasks; completing goes through
-- complete_study_task() so the streak and activity stay in step
-- ---------------------------------------------------------------------------

revoke insert, update on public.study_tasks from authenticated;
grant insert (
  id,
  learner_id,
  session_id,
  lesson_id,
  subject_id,
  title,
  due_on,
  start_time,
  end_time
) on public.study_tasks to authenticated;
grant update (session_id, lesson_id, subject_id, title, due_on, start_time, end_time)
  on public.study_tasks to authenticated;

alter table public.study_tasks
  add constraint study_tasks_title_not_blank check (btrim(title) <> ''),
  add constraint study_tasks_end_after_start check (end_time > start_time);

-- A task may only point at the learner's own study session.
create function public.guard_study_task_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.session_id is not null and not exists (
    select 1
    from public.study_sessions s
    where s.id = new.session_id and s.learner_id = new.learner_id
  ) then
    raise exception 'invalid_input';
  end if;
  return new;
end;
$$;

create trigger study_tasks_guard_session
  before insert or update of session_id, learner_id on public.study_tasks
  for each row execute function public.guard_study_task_session();

-- ---------------------------------------------------------------------------
-- Streaks
-- ---------------------------------------------------------------------------

-- The last milestone celebrated and the first day of the run it belongs to, so unticking and
-- ticking again cannot replay a celebration within the same run of days.
alter table public.streaks
  add column celebrated_milestone integer,
  add column celebrated_run_started_on date;

-- Rebuilds a learner's streak row from study_activity: current_length is the run of days that
-- ends on the last active day, longest_length the longest run ever. Whether the current run is
-- still alive depends on the day it is read (alive when the last active day is today or
-- yesterday), so readers apply that rule themselves.
create function public.refresh_streak(p_learner_id uuid, p_today date)
returns public.streaks
language plpgsql
set search_path = ''
as $$
declare
  v_streak public.streaks;
begin
  with days as (
    select distinct a.activity_on as day
    from public.study_activity a
    where a.learner_id = p_learner_id and a.activity_on <= p_today
  ),
  runs as (
    select count(*)::integer as length, max(numbered.day) as last_day
    from (select d.day, d.day - (row_number() over (order by d.day))::integer as run from days d)
      numbered
    group by numbered.run
  )
  insert into public.streaks as s (learner_id, current_length, longest_length, last_active_on)
  select
    p_learner_id,
    coalesce((select r.length from runs r order by r.last_day desc limit 1), 0),
    coalesce((select max(r.length) from runs r), 0),
    (select max(r.last_day) from runs r)
  on conflict (learner_id) do update
  set
    current_length = excluded.current_length,
    longest_length = excluded.longest_length,
    last_active_on = excluded.last_active_on
  returning * into v_streak;
  return v_streak;
end;
$$;

-- Ticks or unticks one of the caller's tasks (Product Bible 3.5 and 5.4). Ticking records the
-- day's activity (minutes from the task's start and end time, else 0) and rebuilds the streak.
-- Unticking is allowed on the day the task was ticked and removes that activity again; a task
-- ticked on an earlier day stays done (not_allowed), so past days cannot be rewritten. Calling it
-- again with the same value changes nothing. milestone is 3, 5, 7, 14, 30, 60 or 100 when this
-- call took the current streak up to that number for the first time in this run of days, else
-- null, so an untick and a new tick on the same day do not celebrate again.
create function public.complete_study_task(p_task_id uuid, p_done boolean default true)
returns table (
  task_id uuid,
  completed_at timestamptz,
  current_streak integer,
  longest_streak integer,
  last_active_on date,
  milestone integer,
  tasks_today integer,
  tasks_done_today integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Africa/Johannesburg')::date;
  v_task public.study_tasks;
  v_before integer;
  v_after integer;
  v_streak public.streaks;
  v_minutes integer := 0;
  v_run_started_on date;
  v_milestone integer;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if p_task_id is null or p_done is null then
    raise exception 'invalid_input';
  end if;
  if not public.has_consent() then
    raise exception 'consent_required';
  end if;

  -- One streak rebuild at a time per learner, so two quick ticks both count.
  perform pg_advisory_xact_lock(hashtext('streak:' || v_uid::text));

  select * into v_task
  from public.study_tasks t
  where t.id = p_task_id and t.learner_id = v_uid
  for update;
  if not found then
    raise exception 'not_found';
  end if;

  select case when s.last_active_on >= v_today - 1 then s.current_length else 0 end
  into v_before
  from public.streaks s
  where s.learner_id = v_uid;
  v_before := coalesce(v_before, 0);

  if p_done and v_task.completed_at is null then
    if v_task.start_time is not null and v_task.end_time is not null then
      v_minutes := least(
        720,
        (extract(epoch from (v_task.end_time - v_task.start_time)) / 60)::integer
      );
    end if;
    update public.study_tasks t set completed_at = now() where t.id = v_task.id
    returning * into v_task;
    insert into public.study_activity (learner_id, activity_on, kind, minutes, ref_id)
    values (v_uid, v_today, 'task', v_minutes, v_task.id);
  elsif not p_done and v_task.completed_at is not null then
    if (v_task.completed_at at time zone 'Africa/Johannesburg')::date <> v_today then
      raise exception 'not_allowed';
    end if;
    update public.study_tasks t set completed_at = null where t.id = v_task.id
    returning * into v_task;
    delete from public.study_activity a
    where a.learner_id = v_uid
      and a.kind = 'task'
      and a.ref_id = v_task.id
      and a.activity_on = v_today;
  end if;

  v_streak := public.refresh_streak(v_uid, v_today);
  v_after := case
    when v_streak.last_active_on >= v_today - 1 then v_streak.current_length
    else 0
  end;

  if v_after > v_before and v_after in (3, 5, 7, 14, 30, 60, 100) then
    v_run_started_on := v_streak.last_active_on - (v_after - 1);
    if v_streak.celebrated_run_started_on is distinct from v_run_started_on
      or v_streak.celebrated_milestone < v_after
    then
      v_milestone := v_after;
      update public.streaks s
      set celebrated_milestone = v_after, celebrated_run_started_on = v_run_started_on
      where s.learner_id = v_uid;
    end if;
  end if;

  return query
  select
    v_task.id,
    v_task.completed_at,
    v_after,
    v_streak.longest_length,
    v_streak.last_active_on,
    v_milestone,
    (
      select count(*)::integer
      from public.study_tasks t
      where t.learner_id = v_uid and t.due_on = v_today
    ),
    (
      select count(*)::integer
      from public.study_tasks t
      where t.learner_id = v_uid and t.due_on = v_today and t.completed_at is not null
    );
end;
$$;

-- Parents see the streak as it stands today, not the last stored run.
create or replace function public.parent_learner_summary(p_learner_id uuid)
returns table (
  current_streak integer,
  last_active_on date,
  minutes_last_7_days integer,
  tasks_done_last_7_days integer,
  lessons_completed_last_7_days integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Africa/Johannesburg')::date;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if not exists (
    select 1
    from public.parent_links l
    where l.learner_id = p_learner_id and l.parent_id = auth.uid() and l.status = 'active'
  ) then
    raise exception 'not_allowed';
  end if;

  return query
  select
    coalesce((
      select case when s.last_active_on >= v_today - 1 then s.current_length else 0 end
      from public.streaks s
      where s.learner_id = p_learner_id
    ), 0),
    (select s.last_active_on from public.streaks s where s.learner_id = p_learner_id),
    coalesce((
      select sum(a.minutes)::integer
      from public.study_activity a
      where a.learner_id = p_learner_id and a.activity_on > v_today - 7
    ), 0),
    (
      select count(*)::integer
      from public.study_tasks t
      where t.learner_id = p_learner_id
        and t.completed_at is not null
        and (t.completed_at at time zone 'Africa/Johannesburg')::date > v_today - 7
    ),
    (
      select count(*)::integer
      from public.lesson_progress p
      where p.learner_id = p_learner_id
        and p.completed_at is not null
        and (p.completed_at at time zone 'Africa/Johannesburg')::date > v_today - 7
    );
end;
$$;

-- ---------------------------------------------------------------------------
-- Tip of the Day (Product Bible 3.5 and 2.8)
-- ---------------------------------------------------------------------------

-- One approved tip per day, the same for everyone on that day. A tip scheduled for the day
-- (starts_on equal to it) wins; otherwise the day picks one of the approved tips that have
-- started, in a fixed rotation. Afrikaans learners get Afrikaans tips; when no approved tip has
-- Afrikaans text yet, they get an English tip and language says 'en' (the app shows "Afrikaans
-- coming soon"). Runs with the caller's rights, so Row Level Security on tips applies.
create function public.tip_of_the_day(p_on date default null)
returns table (tip_id uuid, tip_text text, language text, content_id uuid)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_on date := coalesce(p_on, (now() at time zone 'Africa/Johannesburg')::date);
  v_language text;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;

  select p.language into v_language from public.profiles p where p.id = v_uid;
  v_language := coalesce(v_language, 'en');
  if v_language = 'af' and not exists (
    select 1
    from public.tips t
    where t.status = 'approved'
      and (t.starts_on is null or t.starts_on <= v_on)
      and btrim(coalesce(t.text_af, '')) <> ''
  ) then
    v_language := 'en';
  end if;

  return query
  with pool as (
    select
      t.id,
      case when v_language = 'af' then t.text_af else t.text_en end as body,
      t.content_id,
      t.starts_on,
      row_number() over (order by t.id) - 1 as slot,
      count(*) over () as total
    from public.tips t
    where t.status = 'approved'
      and (t.starts_on is null or t.starts_on <= v_on)
      and (v_language = 'en' or btrim(coalesce(t.text_af, '')) <> '')
  )
  select pool.id, pool.body, v_language, pool.content_id
  from pool
  order by
    pool.starts_on is not distinct from v_on desc,
    pool.slot = (((v_on - date '2000-01-01') % pool.total) + pool.total) % pool.total desc,
    pool.id
  limit 1;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notifications (Product Bible 3.15). These run with the caller's rights, so they use the
-- existing policies and the column grant on read_at.
-- ---------------------------------------------------------------------------

create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

create function public.unread_notification_count()
returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  return (
    select count(*)::integer
    from public.notifications n
    where n.user_id = v_uid and n.read_at is null
  );
end;
$$;

-- Marks one of the caller's notifications read. Already read is fine; someone else's
-- notification, or one that does not exist, gives not_found.
create function public.mark_notification_read(p_notification_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  update public.notifications n
  set read_at = now()
  where n.id = p_notification_id and n.user_id = v_uid and n.read_at is null;
  if not found and not exists (
    select 1 from public.notifications n where n.id = p_notification_id and n.user_id = v_uid
  ) then
    raise exception 'not_found';
  end if;
end;
$$;

-- Marks every unread notification of the caller read and returns how many changed.
create function public.mark_all_notifications_read()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  update public.notifications n
  set read_at = now()
  where n.user_id = v_uid and n.read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Dashboard summary (Product Bible 3.5): one call for the countdown, streak card, today's
-- progress and the bell. Runs with the caller's rights.
-- ---------------------------------------------------------------------------

-- next_exam_* is the learner's next trial or final date from today on (null when none is set or
-- all are past); final_exam_* is the next final date, for the "Finals in N days" line.
-- week_activity has seven values, Monday to Sunday of this week, true on days with activity.
create function public.my_dashboard_summary()
returns table (
  today date,
  next_exam_kind text,
  next_exam_on date,
  days_to_next_exam integer,
  final_exam_on date,
  days_to_final_exam integer,
  current_streak integer,
  longest_streak integer,
  last_active_on date,
  week_activity boolean[],
  tasks_today integer,
  tasks_done_today integer,
  unread_notifications integer
)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Africa/Johannesburg')::date;
  v_monday date;
  v_next public.learner_exam_dates;
  v_final date;
  v_streak public.streaks;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  v_monday := v_today - (extract(isodow from v_today)::integer - 1);

  select * into v_next
  from public.learner_exam_dates e
  where e.learner_id = v_uid and e.starts_on >= v_today
  order by e.starts_on, e.kind = 'final'
  limit 1;

  select min(e.starts_on) into v_final
  from public.learner_exam_dates e
  where e.learner_id = v_uid and e.kind = 'final' and e.starts_on >= v_today;

  select * into v_streak from public.streaks s where s.learner_id = v_uid;

  return query
  select
    v_today,
    v_next.kind,
    v_next.starts_on,
    v_next.starts_on - v_today,
    v_final,
    v_final - v_today,
    case when v_streak.last_active_on >= v_today - 1 then v_streak.current_length else 0 end,
    coalesce(v_streak.longest_length, 0),
    v_streak.last_active_on,
    array(
      select exists (
        select 1
        from public.study_activity a
        where a.learner_id = v_uid and a.activity_on = v_monday + offs.n
      )
      from generate_series(0, 6) as offs (n)
      order by offs.n
    ),
    (
      select count(*)::integer
      from public.study_tasks t
      where t.learner_id = v_uid and t.due_on = v_today
    ),
    (
      select count(*)::integer
      from public.study_tasks t
      where t.learner_id = v_uid and t.due_on = v_today and t.completed_at is not null
    ),
    (
      select count(*)::integer
      from public.notifications n
      where n.user_id = v_uid and n.read_at is null
    );
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges for the functions created in this file
-- ---------------------------------------------------------------------------

revoke execute on function
  public.guard_study_task_session(),
  public.refresh_streak(uuid, date),
  public.complete_study_task(uuid, boolean),
  public.tip_of_the_day(date),
  public.unread_notification_count(),
  public.mark_notification_read(uuid),
  public.mark_all_notifications_read(),
  public.my_dashboard_summary()
from public, anon, authenticated;

grant execute on function
  public.complete_study_task(uuid, boolean),
  public.tip_of_the_day(date),
  public.unread_notification_count(),
  public.mark_notification_read(uuid),
  public.mark_all_notifications_read(),
  public.my_dashboard_summary()
to authenticated;

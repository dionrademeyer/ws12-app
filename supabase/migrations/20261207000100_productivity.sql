-- Sprint 4 Productivity (Product Bible 3.7 Goals and 3.8 Planner, docs/api-contract.md): goals
-- checked on the server, planner sessions that complete through the streak engine, template and
-- AI proposals the learner accepts or rejects, and one clock for every South African day.
--
-- Validation triggers raise invalid_input (SQLSTATE 23514) so the app can show a translated
-- message; the table checks stay as a second line of defence.
--
-- Privileges: every function created here is revoked from public, anon and authenticated at the
-- end of this file, and granted to authenticated only when the app calls it. Add any new grant to
-- the expected list in supabase/tests/rls.test.ts.

-- ---------------------------------------------------------------------------
-- One clock for "now" and "today"
-- ---------------------------------------------------------------------------

-- Every streak, planner and goal rule reads the time here, so they all agree on one South African
-- day (the schema keeps no per-learner time zone, Product Bible 6.1). The tests replace
-- app_now() to move the clock across midnight.
create function public.app_now()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select now();
$$;

create function public.sa_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (public.app_now() at time zone 'Africa/Johannesburg')::date;
$$;

-- ---------------------------------------------------------------------------
-- Streak engine: shared by complete_study_task() and complete_study_session()
-- ---------------------------------------------------------------------------

-- The streak as it stands on p_today: the stored run while its last day is today or yesterday,
-- else 0, because a missed day breaks the run.
create function public.streak_on(p_learner_id uuid, p_today date)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select case when s.last_active_on >= p_today - 1 then s.current_length else 0 end
    from public.streaks s
    where s.learner_id = p_learner_id
  ), 0);
$$;

-- Rebuilds the streak after a change to study_activity and decides the celebration. p_before is
-- streak_on() read before the change. milestone is set only when the change took the streak up
-- to 3, 5, 7, 14, 30, 60 or 100 for the first time in this run of days. Callers hold the
-- per-learner streak lock.
create function public.apply_streak_change(p_learner_id uuid, p_today date, p_before integer)
returns table (
  current_streak integer,
  longest_streak integer,
  last_active_on date,
  milestone integer
)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_streak public.streaks;
  v_after integer;
  v_run_started_on date;
  v_milestone integer;
begin
  v_streak := public.refresh_streak(p_learner_id, p_today);
  v_after := case
    when v_streak.last_active_on >= p_today - 1 then v_streak.current_length
    else 0
  end;

  if v_after > p_before and v_after in (3, 5, 7, 14, 30, 60, 100) then
    v_run_started_on := v_streak.last_active_on - (v_after - 1);
    if v_streak.celebrated_run_started_on is distinct from v_run_started_on
      or v_streak.celebrated_milestone < v_after
    then
      v_milestone := v_after;
      update public.streaks s
      set celebrated_milestone = v_after, celebrated_run_started_on = v_run_started_on
      where s.learner_id = p_learner_id;
    end if;
  end if;

  return query select v_after, v_streak.longest_length, v_streak.last_active_on, v_milestone;
end;
$$;

-- Same contract as in Sprint 3; now reads the shared clock and the shared streak engine.
create or replace function public.complete_study_task(p_task_id uuid, p_done boolean default true)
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
  v_now timestamptz := public.app_now();
  v_today date := (v_now at time zone 'Africa/Johannesburg')::date;
  v_task public.study_tasks;
  v_before integer;
  v_minutes integer := 0;
  v_change record;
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

  v_before := public.streak_on(v_uid, v_today);

  if p_done and v_task.completed_at is null then
    if v_task.start_time is not null and v_task.end_time is not null then
      v_minutes := least(
        720,
        (extract(epoch from (v_task.end_time - v_task.start_time)) / 60)::integer
      );
    end if;
    update public.study_tasks t set completed_at = v_now where t.id = v_task.id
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

  select * into v_change from public.apply_streak_change(v_uid, v_today, v_before);

  return query
  select
    v_task.id,
    v_task.completed_at,
    v_change.current_streak,
    v_change.longest_streak,
    v_change.last_active_on,
    v_change.milestone,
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

-- Same contract as in Sprint 3; now reads the shared clock.
create or replace function public.my_dashboard_summary()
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
  v_today date := public.sa_today();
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

-- Same contract as in Sprint 3; now reads the shared clock.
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
  v_today date := public.sa_today();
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
    public.streak_on(p_learner_id, v_today),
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
-- Goals (Product Bible 3.7)
-- ---------------------------------------------------------------------------

-- completed_at is set by the server when a goal becomes completed, for progress and the parent
-- summary later; the client cannot write it.
alter table public.goals
  add column completed_at timestamptz,
  add constraint goals_title_not_blank check (btrim(title) <> '');

revoke insert, update on public.goals from authenticated;
grant insert (
  id,
  learner_id,
  type,
  subject_id,
  title,
  current_value,
  target_value,
  deadline,
  status
) on public.goals to authenticated;
grant update (type, subject_id, title, current_value, target_value, deadline, status)
  on public.goals to authenticated;

-- Academic, subject and exam goals are marks, so their values are 0 to 100. Study and personal
-- goals may count other things (hours, sessions, books), so their values only need to be 0 to a
-- million. The target may be empty (the first goal from onboarding has none). A subject goal
-- needs a subject, and any subject must be one of the learner's subjects. A deadline may not be in
-- the past on insert, or when it is changed; editing anything else on a goal whose deadline has
-- passed is fine.
create function public.guard_goal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_mark boolean;
begin
  new.title := btrim(new.title);
  if new.title is null or new.title = '' or char_length(new.title) > 200 then
    raise exception 'invalid_input' using errcode = '23514';
  end if;
  if new.type is null or new.type not in ('academic', 'subject', 'study', 'exam', 'personal') then
    raise exception 'invalid_input' using errcode = '23514';
  end if;
  if new.status is null or new.status not in ('active', 'completed', 'archived') then
    raise exception 'invalid_input' using errcode = '23514';
  end if;

  v_is_mark := new.type in ('academic', 'subject', 'exam');
  if new.current_value is null
    or not (new.current_value between 0 and case when v_is_mark then 100 else 1000000 end)
    or (
      new.target_value is not null
      and not (new.target_value between 0 and case when v_is_mark then 100 else 1000000 end)
    )
  then
    raise exception 'invalid_input' using errcode = '23514';
  end if;

  if new.type = 'subject' and new.subject_id is null then
    raise exception 'invalid_input' using errcode = '23514';
  end if;
  if new.subject_id is not null
    and (
      tg_op = 'INSERT'
      or new.subject_id is distinct from old.subject_id
      or new.learner_id is distinct from old.learner_id
    )
    and not exists (
      select 1
      from public.learner_subjects ls
      where ls.learner_id = new.learner_id and ls.subject_id = new.subject_id
    )
  then
    raise exception 'invalid_input' using errcode = '23514';
  end if;

  if new.deadline is not null
    and (tg_op = 'INSERT' or new.deadline is distinct from old.deadline)
    and new.deadline < public.sa_today()
  then
    raise exception 'invalid_input' using errcode = '23514';
  end if;

  if new.status = 'completed' then
    if tg_op = 'INSERT' or old.status <> 'completed' then
      new.completed_at := public.app_now();
    else
      new.completed_at := old.completed_at;
    end if;
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;

create trigger goals_guard
  before insert or update on public.goals
  for each row execute function public.guard_goal();

create index goals_learner_deadline_idx on public.goals (learner_id, status, deadline);

-- ---------------------------------------------------------------------------
-- Planner sessions (Product Bible 3.8)
-- ---------------------------------------------------------------------------

-- Status: proposed (a template or AI session waiting for the learner), planned, completed and
-- skipped (reserved; no client path sets it yet). completed_at is when the learner completed it.
alter table public.study_sessions
  drop constraint study_sessions_status_check,
  drop constraint study_sessions_duration_minutes_check,
  add column completed_at timestamptz,
  add constraint study_sessions_status_check
    check (status in ('proposed', 'planned', 'completed', 'skipped')),
  add constraint study_sessions_duration_minutes_check check (duration_minutes between 5 and 600),
  add constraint study_sessions_activity_not_blank check (btrim(activity) <> ''),
  add constraint study_sessions_completed_at_with_status
    check ((status = 'completed') = (completed_at is not null)),
  add constraint study_sessions_learner_never_proposed
    check (status <> 'proposed' or source <> 'learner');

-- A client writes only what the learner types. source, status and completed_at are set by the
-- server: client rows are always source learner, and status changes go through the functions
-- below, so the streak and activity stay in step.
revoke insert, update on public.study_sessions from authenticated;
grant insert (id, learner_id, subject_id, activity, starts_at, duration_minutes, notes)
  on public.study_sessions to authenticated;
grant update (subject_id, activity, starts_at, duration_minutes, notes)
  on public.study_sessions to authenticated;

-- Checks every session write, from the app, the starter plan or the service role. A new session
-- is planned when the learner wrote it and proposed when it came from a template or the AI, so no
-- row can arrive already completed. A completed session keeps its subject, activity, time and
-- duration (the activity already counted); the learner unticks it first to change those.
create function public.guard_study_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.source is null or new.source not in ('learner', 'template', 'ai') then
      raise exception 'invalid_input' using errcode = '23514';
    end if;
    new.status := case when new.source = 'learner' then 'planned' else 'proposed' end;
    new.completed_at := null;
  elsif old.status = 'completed'
    and new.status = 'completed'
    and (
      new.subject_id is distinct from old.subject_id
      or new.activity is distinct from old.activity
      or new.starts_at is distinct from old.starts_at
      or new.duration_minutes is distinct from old.duration_minutes
    )
  then
    raise exception 'not_allowed';
  end if;

  new.activity := btrim(new.activity);
  new.notes := nullif(btrim(new.notes), '');
  if new.activity is null
    or new.activity = ''
    or char_length(new.activity) > 200
    or char_length(new.notes) > 2000
    or new.starts_at is null
    or new.duration_minutes is null
    or new.duration_minutes not between 5 and 600
  then
    raise exception 'invalid_input' using errcode = '23514';
  end if;

  if new.subject_id is not null
    and (
      tg_op = 'INSERT'
      or new.subject_id is distinct from old.subject_id
      or new.learner_id is distinct from old.learner_id
    )
    and not exists (
      select 1
      from public.learner_subjects ls
      where ls.learner_id = new.learner_id and ls.subject_id = new.subject_id
    )
  then
    raise exception 'invalid_input' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger study_sessions_guard
  before insert or update on public.study_sessions
  for each row execute function public.guard_study_session();

-- Completes or uncompletes one of the caller's sessions. Completing records today's study
-- activity (kind session, minutes = duration) and rebuilds the streak, like complete_study_task.
-- A proposed session must be accepted first, and a session on a later South African day cannot be
-- completed yet (both not_allowed). Uncompleting is allowed on the day it was completed and takes
-- that activity back out; a session completed on an earlier day stays completed (not_allowed).
create function public.complete_study_session(
  p_session_id uuid,
  p_completed boolean default true
)
returns table (
  session_id uuid,
  status text,
  completed_at timestamptz,
  current_streak integer,
  longest_streak integer,
  last_active_on date,
  milestone integer,
  sessions_today integer,
  sessions_done_today integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := public.app_now();
  v_today date := (v_now at time zone 'Africa/Johannesburg')::date;
  v_session public.study_sessions;
  v_before integer;
  v_change record;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if p_session_id is null or p_completed is null then
    raise exception 'invalid_input';
  end if;
  if not public.has_consent() then
    raise exception 'consent_required';
  end if;

  perform pg_advisory_xact_lock(hashtext('streak:' || v_uid::text));

  select * into v_session
  from public.study_sessions s
  where s.id = p_session_id and s.learner_id = v_uid
  for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_session.status = 'proposed' then
    raise exception 'not_allowed';
  end if;

  v_before := public.streak_on(v_uid, v_today);

  if p_completed and v_session.status <> 'completed' then
    if (v_session.starts_at at time zone 'Africa/Johannesburg')::date > v_today then
      raise exception 'not_allowed';
    end if;
    update public.study_sessions s
    set status = 'completed', completed_at = v_now
    where s.id = v_session.id
    returning * into v_session;
    insert into public.study_activity (learner_id, activity_on, kind, minutes, ref_id)
    values (v_uid, v_today, 'session', v_session.duration_minutes, v_session.id);
  elsif not p_completed and v_session.status = 'completed' then
    if (v_session.completed_at at time zone 'Africa/Johannesburg')::date <> v_today then
      raise exception 'not_allowed';
    end if;
    update public.study_sessions s
    set status = 'planned', completed_at = null
    where s.id = v_session.id
    returning * into v_session;
    delete from public.study_activity a
    where a.learner_id = v_uid
      and a.kind = 'session'
      and a.ref_id = v_session.id
      and a.activity_on = v_today;
  end if;

  select * into v_change from public.apply_streak_change(v_uid, v_today, v_before);

  return query
  select
    v_session.id,
    v_session.status,
    v_session.completed_at,
    v_change.current_streak,
    v_change.longest_streak,
    v_change.last_active_on,
    v_change.milestone,
    (
      select count(*)::integer
      from public.study_sessions s
      where s.learner_id = v_uid
        and s.status <> 'proposed'
        and (s.starts_at at time zone 'Africa/Johannesburg')::date = v_today
    ),
    (
      select count(*)::integer
      from public.study_sessions s
      where s.learner_id = v_uid
        and s.status = 'completed'
        and (s.starts_at at time zone 'Africa/Johannesburg')::date = v_today
    );
end;
$$;

-- The learner accepts a template or AI proposal: it becomes a planned session. Accepting one that
-- was already accepted changes nothing; a session the learner wrote was never a proposal.
create function public.accept_session_proposal(p_session_id uuid)
returns public.study_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.study_sessions;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if p_session_id is null then
    raise exception 'invalid_input';
  end if;
  if not public.has_consent() then
    raise exception 'consent_required';
  end if;

  select * into v_session
  from public.study_sessions s
  where s.id = p_session_id and s.learner_id = v_uid
  for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_session.source = 'learner' then
    raise exception 'not_allowed';
  end if;

  if v_session.status = 'proposed' then
    update public.study_sessions s
    set status = 'planned'
    where s.id = v_session.id
    returning * into v_session;
  end if;
  return v_session;
end;
$$;

-- The learner rejects a proposal: it is deleted. Only proposed sessions can be rejected; an
-- accepted session is deleted like any other.
create function public.reject_session_proposal(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if p_session_id is null then
    raise exception 'invalid_input';
  end if;

  select s.status into v_status
  from public.study_sessions s
  where s.id = p_session_id and s.learner_id = v_uid
  for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_status <> 'proposed' then
    raise exception 'not_allowed';
  end if;

  delete from public.study_sessions s where s.id = p_session_id;
end;
$$;

-- The starter plan (Product Bible 3.8 empty state): the app builds simple slots from the
-- learner's study days and times, with activity text in the learner's language, and this saves
-- them as template proposals for the learner to accept or reject. Calling it again replaces the
-- template proposals still waiting; accepted sessions stay.
--
-- p_slots: a JSON array of 1 to 28 objects with exactly starts_at (ISO 8601 with a time zone
-- offset or Z, from now to 27 days ahead in South African days), duration_minutes (whole number
-- 5 to 600), activity (1 to 200 characters) and optionally subject_id (null or one of the
-- learner's subjects).
create function public.create_starter_plan(p_slots jsonb)
returns setof public.study_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := public.app_now();
  v_today date := (v_now at time zone 'Africa/Johannesburg')::date;
  v_slot jsonb;
  v_starts_at timestamptz;
  v_subject_id uuid;
  v_duration numeric;
  v_ids uuid[] := '{}';
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if not public.has_consent() then
    raise exception 'consent_required';
  end if;
  if p_slots is null
    or jsonb_typeof(p_slots) <> 'array'
    or jsonb_array_length(p_slots) not between 1 and 28
  then
    raise exception 'invalid_input';
  end if;

  delete from public.study_sessions s
  where s.learner_id = v_uid and s.source = 'template' and s.status = 'proposed';

  for v_slot in select value from jsonb_array_elements(p_slots) loop
    if jsonb_typeof(v_slot) <> 'object'
      or not (v_slot ?& array['starts_at', 'duration_minutes', 'activity'])
      or exists (
        select 1
        from jsonb_object_keys(v_slot) as k (key)
        where k.key not in ('starts_at', 'duration_minutes', 'activity', 'subject_id')
      )
      or jsonb_typeof(v_slot -> 'starts_at') <> 'string'
      or v_slot ->> 'starts_at'
        !~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)$'
      or jsonb_typeof(v_slot -> 'duration_minutes') <> 'number'
      or jsonb_typeof(v_slot -> 'activity') <> 'string'
      or coalesce(jsonb_typeof(v_slot -> 'subject_id'), 'null') not in ('null', 'string')
    then
      raise exception 'invalid_input';
    end if;

    begin
      v_starts_at := (v_slot ->> 'starts_at')::timestamptz;
      v_subject_id := (v_slot ->> 'subject_id')::uuid;
      v_duration := (v_slot ->> 'duration_minutes')::numeric;
    exception
      when others then
        raise exception 'invalid_input';
    end;
    if v_duration <> trunc(v_duration)
      or v_duration not between 5 and 600
      or v_starts_at < v_now
      or (v_starts_at at time zone 'Africa/Johannesburg')::date > v_today + 27
    then
      raise exception 'invalid_input';
    end if;

    insert into public.study_sessions
      (learner_id, subject_id, activity, starts_at, duration_minutes, source)
    values (
      v_uid,
      v_subject_id,
      v_slot ->> 'activity',
      v_starts_at,
      v_duration::smallint,
      'template'
    )
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;

  return query
  select * from public.study_sessions s where s.id = any (v_ids) order by s.starts_at, s.id;
end;
$$;

-- The Planner's Today, Week and Month views: the caller's sessions whose South African day is
-- from p_from to p_to (both included, at most 92 days), proposals included, in time order. Runs
-- with the caller's rights, so Row Level Security applies.
create function public.my_study_sessions(p_from date, p_to date)
returns table (
  id uuid,
  on_date date,
  start_time time,
  starts_at timestamptz,
  duration_minutes smallint,
  subject_id uuid,
  activity text,
  notes text,
  status text,
  source text,
  completed_at timestamptz
)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 91 then
    raise exception 'invalid_input';
  end if;

  return query
  select
    s.id,
    (s.starts_at at time zone 'Africa/Johannesburg')::date,
    (s.starts_at at time zone 'Africa/Johannesburg')::time,
    s.starts_at,
    s.duration_minutes,
    s.subject_id,
    s.activity,
    s.notes,
    s.status,
    s.source,
    s.completed_at
  from public.study_sessions s
  where s.learner_id = v_uid
    and s.starts_at >= (p_from::timestamp at time zone 'Africa/Johannesburg')
    and s.starts_at < ((p_to + 1)::timestamp at time zone 'Africa/Johannesburg')
  order by s.starts_at, s.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges for the functions created in this file
-- ---------------------------------------------------------------------------

revoke execute on function
  public.app_now(),
  public.sa_today(),
  public.streak_on(uuid, date),
  public.apply_streak_change(uuid, date, integer),
  public.guard_goal(),
  public.guard_study_session(),
  public.complete_study_session(uuid, boolean),
  public.accept_session_proposal(uuid),
  public.reject_session_proposal(uuid),
  public.create_starter_plan(jsonb),
  public.my_study_sessions(date, date)
from public, anon, authenticated;

-- app_now() and sa_today() are granted because my_dashboard_summary() runs with the caller's
-- rights; they only tell the time.
grant execute on function
  public.app_now(),
  public.sa_today(),
  public.complete_study_session(uuid, boolean),
  public.accept_session_proposal(uuid),
  public.reject_session_proposal(uuid),
  public.create_starter_plan(jsonb),
  public.my_study_sessions(date, date)
to authenticated;

-- Sprint 5 Intelligence (Product Bible 3.9 Progress, 7.3 Your Next Win, 10 Analytics and 13.3
-- Weekly progress update, docs/api-contract.md): the Progress screen's numbers from real state,
-- marks that learners add themselves, analytics events with minimum data, admin aggregates that
-- hide small groups, and the parent weekly summary (data only; nothing is sent).
--
-- Earlier migrations are already applied to the project and are never edited. Everything for
-- Sprint 5 is in this file.
--
-- Privileges: every function created here is revoked from public, anon and authenticated at the
-- end of this file, and granted to authenticated only when the app calls it. Add any new grant to
-- the expected list in supabase/tests/rls.test.ts.

-- ---------------------------------------------------------------------------
-- Subject marks (Product Bible 3.9): the learner's own marks, checked on the server
-- ---------------------------------------------------------------------------

-- Two marks on the same day are ordered by when they were added.
alter table public.subject_marks add column created_at timestamptz not null default now();

create index subject_marks_recent_idx
  on public.subject_marks (learner_id, subject_id, recorded_on desc, created_at desc);

-- A mark belongs to one of the learner's subjects and to a South African day from two years ago
-- up to today (checked when the mark is added or its day changes, so an old mark can still be
-- corrected). The table checks keep the mark between 0 and 100 and the kind to the four kinds.
create function public.guard_subject_mark()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := public.sa_today();
begin
  if new.recorded_on is null
    or (
      (tg_op = 'INSERT' or new.recorded_on is distinct from old.recorded_on)
      and (new.recorded_on > v_today or new.recorded_on < v_today - 730)
    )
  then
    raise exception 'invalid_input' using errcode = '23514';
  end if;
  if (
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

create trigger subject_marks_guard
  before insert or update on public.subject_marks
  for each row execute function public.guard_subject_mark();

-- ---------------------------------------------------------------------------
-- Progress (Product Bible 3.9)
-- ---------------------------------------------------------------------------

-- The subject a study_activity row was for: the subject of the task or session it records.
create function public.activity_subject(p_kind text, p_ref_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select case p_kind
    when 'task' then (select t.subject_id from public.study_tasks t where t.id = p_ref_id)
    when 'session' then (select s.subject_id from public.study_sessions s where s.id = p_ref_id)
  end;
$$;

-- Everything the Progress screen and Your Next Win v2 need, in one call, for the caller only.
-- Runs with the caller's rights, so Row Level Security applies to every table it reads. Weeks
-- run Monday to Sunday and months are calendar months, in South African days. Percentages and
-- "needs attention" are worked out in the app (src/domain/progress.ts) from these numbers.
create function public.my_progress()
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := public.sa_today();
  v_monday date;
  v_month_start date;
  v_month_end date;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  v_monday := v_today - (extract(isodow from v_today)::integer - 1);
  v_month_start := date_trunc('month', v_today)::date;
  v_month_end := (v_month_start + interval '1 month')::date - 1;

  with activity as (
    select a.activity_on, a.minutes, public.activity_subject(a.kind, a.ref_id) as subject_id
    from public.study_activity a
    where a.learner_id = v_uid
  ),
  streak as (
    select
      case when s.last_active_on >= v_today - 1 then s.current_length else 0 end as current,
      s.longest_length as longest
    from public.streaks s
    where s.learner_id = v_uid
  )
  select jsonb_build_object(
    'today', v_today,
    'week_start', v_monday,
    'month_start', v_month_start,
    'has_activity', exists (select 1 from activity),
    'week', jsonb_build_object(
      'tasks_planned', (
        select count(*)
        from public.study_tasks t
        where t.learner_id = v_uid and t.due_on between v_monday and v_monday + 6
      ),
      'tasks_done', (
        select count(*)
        from public.study_tasks t
        where t.learner_id = v_uid
          and t.due_on between v_monday and v_monday + 6
          and t.completed_at is not null
      ),
      'sessions_planned', (
        select count(*)
        from public.study_sessions s
        where s.learner_id = v_uid
          and s.status <> 'proposed'
          and (s.starts_at at time zone 'Africa/Johannesburg')::date
            between v_monday and v_monday + 6
      ),
      'sessions_done', (
        select count(*)
        from public.study_sessions s
        where s.learner_id = v_uid
          and s.status = 'completed'
          and (s.starts_at at time zone 'Africa/Johannesburg')::date
            between v_monday and v_monday + 6
      ),
      'minutes', (
        select coalesce(sum(a.minutes), 0)
        from activity a
        where a.activity_on between v_monday and v_monday + 6
      )
    ),
    'week_days', (
      select jsonb_agg(
        jsonb_build_object(
          'on', d.day::date,
          'minutes', (select coalesce(sum(a.minutes), 0) from activity a where a.activity_on = d.day)
        )
        order by d.day
      )
      from generate_series(v_monday, v_monday + 6, interval '1 day') as d (day)
    ),
    'month_days', (
      select jsonb_agg(
        jsonb_build_object(
          'on', d.day::date,
          'minutes', (select coalesce(sum(a.minutes), 0) from activity a where a.activity_on = d.day)
        )
        order by d.day
      )
      from generate_series(v_month_start, v_month_end, interval '1 day') as d (day)
    ),
    'month', jsonb_build_object(
      'minutes', (
        select coalesce(sum(a.minutes), 0)
        from activity a
        where a.activity_on between v_month_start and v_month_end
      ),
      'study_days', (
        select count(distinct a.activity_on)
        from activity a
        where a.activity_on between v_month_start and v_month_end
      )
    ),
    'streak', jsonb_build_object(
      'current', coalesce((select s.current from streak s), 0),
      'longest', coalesce((select s.longest from streak s), 0)
    ),
    'subjects', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'subject_id', ls.subject_id,
          'target_mark', ls.target_mark,
          'current_mark', ls.current_mark,
          'recent_marks', coalesce((
            select jsonb_agg(m.mark order by m.recorded_on desc, m.created_at desc)
            from (
              select sm.mark, sm.recorded_on, sm.created_at
              from public.subject_marks sm
              where sm.learner_id = v_uid and sm.subject_id = ls.subject_id
              order by sm.recorded_on desc, sm.created_at desc
              limit 3
            ) m
          ), '[]'::jsonb),
          'mark_count', (
            select count(*)
            from public.subject_marks sm
            where sm.learner_id = v_uid and sm.subject_id = ls.subject_id
          ),
          'last_practice_on', (
            select max(a.activity_on) from activity a where a.subject_id = ls.subject_id
          ),
          'minutes_this_week', (
            select coalesce(sum(a.minutes), 0)
            from activity a
            where a.subject_id = ls.subject_id and a.activity_on between v_monday and v_today
          ),
          -- The same days of last week (Monday up to the same weekday), for a fair comparison.
          'minutes_last_week', (
            select coalesce(sum(a.minutes), 0)
            from activity a
            where a.subject_id = ls.subject_id
              and a.activity_on between v_monday - 7 and v_today - 7
          )
        )
        order by s.code
      )
      from public.learner_subjects ls
      join public.subjects s on s.id = ls.subject_id
      where ls.learner_id = v_uid
    ), '[]'::jsonb),
    'goals', jsonb_build_object(
      'active', (
        select count(*) from public.goals g where g.learner_id = v_uid and g.status = 'active'
      ),
      'completed', (
        select count(*) from public.goals g where g.learner_id = v_uid and g.status = 'completed'
      )
    ),
    'lessons', jsonb_build_object(
      'completed', (
        select count(*)
        from public.lesson_progress p
        where p.learner_id = v_uid and p.completed_at is not null
      ),
      'total', 52
    ),
    'assessments', coalesce((
      select jsonb_agg(
        jsonb_build_object('questionnaire_id', x.questionnaire_id, 'completed_on', x.completed_on)
        order by x.completed_on desc
      )
      from (
        select
          aa.questionnaire_id,
          max((aa.completed_at at time zone 'Africa/Johannesburg')::date) as completed_on
        from public.assessment_attempts aa
        where aa.learner_id = v_uid and aa.completed_at is not null
        group by aa.questionnaire_id
      ) x
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Analytics events (Product Bible 10.1 and 10.4)
-- ---------------------------------------------------------------------------

-- The events WS12 records and the only properties each may carry. Types: bool, int (a whole
-- number 0 to 100000), uuid, or a list of the only codes allowed. Nothing else is accepted, so
-- no free text, names, emails or messages can reach the table. rule_code lists the Your Next Win
-- rules (nextWinRules in src/domain/nextWin.ts).
create function public.analytics_event_props()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{
    "user_registered": {"method": ["google", "email", "other"], "is_adult": "bool"},
    "consent_requested": {"channel": ["email", "sms", "invite"]},
    "consent_given": {},
    "onboarding_step_completed": {"step": "int"},
    "onboarding_completed": {},
    "task_created": {"source": ["learner", "lesson"]},
    "task_completed": {"subject_id": "uuid"},
    "study_session_started": {"subject_id": "uuid"},
    "study_session_completed": {"subject_id": "uuid", "minutes": "int"},
    "goal_created": {"type": ["academic", "subject", "study", "exam", "personal"]},
    "goal_completed": {"type": ["academic", "subject", "study", "exam", "personal"]},
    "lesson_opened": {"mls_number": "int"},
    "lesson_completed": {"mls_number": "int"},
    "assessment_started": {"questionnaire_id": "uuid"},
    "assessment_completed": {"questionnaire_id": "uuid", "is_retake": "bool"},
    "ai_tutor_opened": {},
    "ai_question_asked": {"had_source": "bool"},
    "strategy_viewed": {"content_id": "uuid"},
    "tip_viewed": {"tip_id": "uuid"},
    "streak_extended": {"length": "int"},
    "next_win_shown": {"rule_code": ["set_exam_date", "plan_today", "read_lesson", "read_preview", "subject_practice", "practice_dropped", "goal_behind", "keep_streak", "exam_soon", "next_task", "day_done"]},
    "next_win_acted": {"rule_code": ["set_exam_date", "plan_today", "read_lesson", "read_preview", "subject_practice", "practice_dropped", "goal_behind", "keep_streak", "exam_soon", "next_task", "day_done"]},
    "parent_link_created": {"initiated_by": ["learner", "parent"]},
    "library_download": {"file_id": "uuid"},
    "purchase_completed": {"tier": ["free", "r99", "r199", "r349"], "provider": ["payfast", "stripe"]}
  }'::jsonb;
$$;

-- Events the app may record itself. The rest are written by the database from the real action
-- (a tick, a completed session, a new goal, a streak, consent, a link or a payment), so a client
-- cannot invent them.
create function public.analytics_client_events()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'onboarding_step_completed',
    'onboarding_completed',
    'study_session_started',
    'lesson_opened',
    'lesson_completed',
    'assessment_started',
    'assessment_completed',
    'ai_tutor_opened',
    'ai_question_asked',
    'strategy_viewed',
    'tip_viewed',
    'next_win_shown',
    'next_win_acted',
    'library_download'
  ];
$$;

-- At most this many events per person in 24 hours from the app, so a broken or hostile client
-- cannot flood the table.
create function public.analytics_client_daily_limit()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 500;
$$;

-- How many events the app recorded for the caller in the last 24 hours (events from real actions
-- do not count). Security definer because clients cannot read analytics_events; it only ever
-- counts the caller's own events.
create function public.analytics_recent_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.analytics_events e
  where e.user_id = auth.uid()
    and e.created_at > now() - interval '24 hours'
    and e.event = any (public.analytics_client_events());
$$;

create index analytics_events_user_created_idx on public.analytics_events (user_id, created_at);
create index analytics_events_event_created_idx on public.analytics_events (event, created_at);

-- Checks every event: a known name, an object of known properties with the right types, and for
-- app writes, an event the app may record and the daily limit. Runs with the caller's rights so
-- it can tell an app write (role authenticated) from a database write.
create function public.guard_analytics_event()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_spec jsonb := public.analytics_event_props() -> new.event;
  v_key text;
  v_value jsonb;
  v_ok boolean;
begin
  if v_spec is null or new.props is null or jsonb_typeof(new.props) <> 'object' then
    raise exception 'invalid_input' using errcode = '23514';
  end if;

  for v_key, v_value in select p.key, p.value from jsonb_each(new.props) as p loop
    v_ok := case
      when jsonb_typeof(v_spec -> v_key) = 'array' then jsonb_typeof(v_value) = 'string'
        and (v_spec -> v_key) ? (v_value #>> '{}')
      else case v_spec ->> v_key
        when 'bool' then jsonb_typeof(v_value) = 'boolean'
        when 'int' then jsonb_typeof(v_value) = 'number' and v_value::text ~ '^[0-9]{1,6}$'
          and v_value::text::integer <= 100000
        when 'uuid' then jsonb_typeof(v_value) = 'string'
          and (v_value #>> '{}') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        else false
      end
    end;
    if not v_ok then
      raise exception 'invalid_input' using errcode = '23514';
    end if;
  end loop;

  if current_user in ('authenticated', 'anon') then
    if not new.event = any (public.analytics_client_events()) then
      raise exception 'not_allowed';
    end if;
    if public.analytics_recent_count() >= public.analytics_client_daily_limit() then
      raise exception 'rate_limited';
    end if;
  end if;
  new.created_at := now();
  return new;
end;
$$;

create trigger analytics_events_guard
  before insert on public.analytics_events
  for each row execute function public.guard_analytics_event();

-- Records an event from the database. Events about a minor are recorded only once a parent has
-- given consent, except the few the consent flow itself needs (Product Bible 6.3). An analytics
-- problem never undoes the learner's action, so any error here is dropped.
create function public.track_server_event(p_user_id uuid, p_event text, p_props jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is not null
    and p_event not in (
      'user_registered',
      'consent_requested',
      'consent_given',
      'parent_link_created',
      'purchase_completed'
    )
    and not public.has_consent_for(p_user_id)
  then
    return;
  end if;
  insert into public.analytics_events (user_id, event, props)
  values (p_user_id, p_event, jsonb_strip_nulls(coalesce(p_props, '{}'::jsonb)));
exception
  when others then
    return;
end;
$$;

-- user_registered: once, when the person answers the age question. method is the sign-in
-- provider (google or email).
create function public.track_user_registered()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_provider text;
begin
  select u.raw_app_meta_data ->> 'provider' into v_provider from auth.users u where u.id = new.user_id;
  perform public.track_server_event(
    new.user_id,
    'user_registered',
    jsonb_build_object(
      'method', case when v_provider in ('google', 'email') then v_provider else 'other' end,
      'is_adult', new.is_adult
    )
  );
  return null;
end;
$$;

create trigger age_declarations_track
  after insert on public.age_declarations
  for each row execute function public.track_user_registered();

-- consent_requested and consent_given, about the learner. channel is email for a request sent
-- to a parent, invite when it came from a parent's invite code.
create function public.track_consent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.track_server_event(
      new.learner_id,
      'consent_requested',
      jsonb_build_object('channel', case when new.link_id is null then 'email' else 'invite' end)
    );
  elsif new.status = 'given' and old.status is distinct from 'given' then
    perform public.track_server_event(new.learner_id, 'consent_given', '{}'::jsonb);
  end if;
  return null;
end;
$$;

create trigger parental_consents_track
  after insert or update of status on public.parental_consents
  for each row execute function public.track_consent();

-- task_created (source learner, or lesson for a lesson task) and task_completed.
create function public.track_study_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.track_server_event(
      new.learner_id,
      'task_created',
      jsonb_build_object('source', case when new.lesson_id is null then 'learner' else 'lesson' end)
    );
  elsif new.completed_at is not null and old.completed_at is null then
    perform public.track_server_event(
      new.learner_id,
      'task_completed',
      jsonb_build_object('subject_id', new.subject_id)
    );
  end if;
  return null;
end;
$$;

create trigger study_tasks_track
  after insert or update of completed_at on public.study_tasks
  for each row execute function public.track_study_task();

create function public.track_study_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    perform public.track_server_event(
      new.learner_id,
      'study_session_completed',
      jsonb_build_object('subject_id', new.subject_id, 'minutes', new.duration_minutes)
    );
  end if;
  return null;
end;
$$;

create trigger study_sessions_track
  after update of status on public.study_sessions
  for each row execute function public.track_study_session();

create function public.track_goal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.track_server_event(
      new.learner_id,
      'goal_created',
      jsonb_build_object('type', new.type)
    );
  end if;
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    perform public.track_server_event(
      new.learner_id,
      'goal_completed',
      jsonb_build_object('type', new.type)
    );
  end if;
  return null;
end;
$$;

create trigger goals_track
  after insert or update of status on public.goals
  for each row execute function public.track_goal();

-- streak_extended when the current run grows. An untick and a new tick on the same day reach the
-- same length again; that is recorded once.
create function public.track_streak()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.current_length > coalesce(old.current_length, 0)
    and not exists (
      select 1
      from public.analytics_events e
      where e.user_id = new.learner_id
        and e.event = 'streak_extended'
        and e.props ->> 'length' = new.current_length::text
        and e.created_at > now() - interval '24 hours'
    )
  then
    perform public.track_server_event(
      new.learner_id,
      'streak_extended',
      jsonb_build_object('length', new.current_length)
    );
  end if;
  return null;
end;
$$;

create trigger streaks_track
  after insert or update of current_length on public.streaks
  for each row execute function public.track_streak();

-- parent_link_created when a link becomes active, about the learner.
create function public.track_parent_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    perform public.track_server_event(
      new.learner_id,
      'parent_link_created',
      jsonb_build_object(
        'initiated_by',
        case when new.initiated_by = new.learner_id then 'learner' else 'parent' end
      )
    );
  end if;
  return null;
end;
$$;

create trigger parent_links_track
  after insert or update of status on public.parent_links
  for each row execute function public.track_parent_link();

-- purchase_completed when a payment is confirmed, about the buyer (unknown until claimed).
create function public.track_purchase()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'paid' and (tg_op = 'INSERT' or old.status is distinct from 'paid') then
    perform public.track_server_event(
      new.buyer_user_id,
      'purchase_completed',
      jsonb_build_object(
        'tier', (select p.tier from public.products p where p.id = new.product_id),
        'provider', new.provider
      )
    );
  end if;
  return null;
end;
$$;

create trigger purchases_track
  after insert or update of status on public.purchases
  for each row execute function public.track_purchase();

-- Smallest group an aggregate may show (Product Bible 10.4, proposed 5).
create function public.analytics_min_group_size()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 5;
$$;

-- Admins only: how often each event happened between two South African days (both included, at
-- most 366 days) and by how many people. An event seen for fewer people than the minimum group
-- size comes back with null counts and hidden true, so no single learner can be picked out.
create function public.admin_event_counts(p_from date, p_to date)
returns table (event text, events integer, people integer, hidden boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if not public.is_admin() then
    raise exception 'not_allowed';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'invalid_input';
  end if;

  return query
  select
    c.event,
    case when c.people >= public.analytics_min_group_size() then c.events end,
    case when c.people >= public.analytics_min_group_size() then c.people end,
    c.people < public.analytics_min_group_size()
  from (
    select
      e.event,
      count(*)::integer as events,
      count(distinct e.user_id)::integer as people
    from public.analytics_events e
    where e.created_at >= (p_from::timestamp at time zone 'Africa/Johannesburg')
      and e.created_at < ((p_to + 1)::timestamp at time zone 'Africa/Johannesburg')
    group by e.event
  ) c
  order by c.event;
end;
$$;

-- ---------------------------------------------------------------------------
-- Parent weekly progress update (Product Bible 13.2 to 13.4), data only
-- ---------------------------------------------------------------------------

-- The suggested activities of the starter plan, saved on sessions as i18n keys (the list is
-- plannerActivityKeys in src/domain/planner.ts). Only these reach a parent; a learner's own
-- words never do.
create function public.planner_activity_keys()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'planner.activity.revise',
    'planner.activity.practice',
    'planner.activity.summarise',
    'planner.activity.pastPaper'
  ];
$$;

-- One linked child's week for the parent: a Monday to Sunday week (p_week_start is that Monday;
-- null means this week, and at most 12 weeks back). Only summary fields: first name, study days
-- (no times), minutes, tasks and sessions done, lessons completed, the streak, the next exam,
-- minutes per subject, suggested activities done as i18n keys, self-assessments completed and
-- results the learner chose to share. Never reflections, chats, answers, free text or times.
-- Nothing is sent from here: sending needs Didi's approval (Product Bible 13.3).
create function public.parent_weekly_summary(p_learner_id uuid, p_week_start date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := public.sa_today();
  v_this_monday date;
  v_monday date;
  v_sunday date;
  v_next public.learner_exam_dates;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if p_learner_id is null then
    raise exception 'invalid_input';
  end if;
  if not exists (
    select 1
    from public.parent_links l
    where l.learner_id = p_learner_id and l.parent_id = v_uid and l.status = 'active'
  ) or not public.has_consent_for(p_learner_id) then
    raise exception 'not_allowed';
  end if;

  v_this_monday := v_today - (extract(isodow from v_today)::integer - 1);
  v_monday := coalesce(p_week_start, v_this_monday);
  if extract(isodow from v_monday) <> 1
    or v_monday > v_this_monday
    or v_monday < v_this_monday - 7 * 12
  then
    raise exception 'invalid_input';
  end if;
  v_sunday := v_monday + 6;

  select * into v_next
  from public.learner_exam_dates e
  where e.learner_id = p_learner_id and e.starts_on >= v_today
  order by e.starts_on, e.kind = 'final'
  limit 1;

  with activity as (
    select a.activity_on, a.minutes, public.activity_subject(a.kind, a.ref_id) as subject_id
    from public.study_activity a
    where a.learner_id = p_learner_id and a.activity_on between v_monday and v_sunday
  )
  select jsonb_build_object(
    'learner_id', p_learner_id,
    'first_name', (select p.first_name from public.profiles p where p.id = p_learner_id),
    'week_start', v_monday,
    'week_end', v_sunday,
    'complete', v_sunday < v_today,
    'study_days', (
      select jsonb_agg(
        exists (select 1 from activity a where a.activity_on = d.day::date) order by d.day
      )
      from generate_series(v_monday, v_sunday, interval '1 day') as d (day)
    ),
    'minutes', (select coalesce(sum(a.minutes), 0) from activity a),
    'tasks_done', (
      select count(*)
      from public.study_tasks t
      where t.learner_id = p_learner_id
        and t.completed_at is not null
        and (t.completed_at at time zone 'Africa/Johannesburg')::date between v_monday and v_sunday
    ),
    'sessions_done', (
      select count(*)
      from public.study_sessions s
      where s.learner_id = p_learner_id
        and s.status = 'completed'
        and (s.completed_at at time zone 'Africa/Johannesburg')::date between v_monday and v_sunday
    ),
    'lessons_completed', (
      select count(*)
      from public.lesson_progress p
      where p.learner_id = p_learner_id
        and p.completed_at is not null
        and (p.completed_at at time zone 'Africa/Johannesburg')::date between v_monday and v_sunday
    ),
    'current_streak', public.streak_on(p_learner_id, v_today),
    'next_exam', case
      when v_next.id is null then null
      else jsonb_build_object('kind', v_next.kind, 'days', v_next.starts_on - v_today)
    end,
    'subjects', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'subject_id', x.subject_id,
          'name_en', s.name_en,
          'name_af', s.name_af,
          'minutes', x.minutes
        )
        order by x.minutes desc, s.code
      )
      from (
        select a.subject_id, sum(a.minutes)::integer as minutes
        from activity a
        where a.subject_id is not null
        group by a.subject_id
      ) x
      join public.subjects s on s.id = x.subject_id
    ), '[]'::jsonb),
    'activities', coalesce((
      select jsonb_agg(jsonb_build_object('key', x.activity, 'count', x.count) order by x.activity)
      from (
        select s.activity, count(*)::integer as count
        from public.study_sessions s
        where s.learner_id = p_learner_id
          and s.status = 'completed'
          and (s.completed_at at time zone 'Africa/Johannesburg')::date between v_monday and v_sunday
          and s.activity = any (public.planner_activity_keys())
        group by s.activity
      ) x
    ), '[]'::jsonb),
    'assessments_completed', (
      select count(*)
      from public.assessment_attempts aa
      where aa.learner_id = p_learner_id
        and aa.completed_at is not null
        and (aa.completed_at at time zone 'Africa/Johannesburg')::date between v_monday and v_sunday
    ),
    'shared_results', coalesce((
      select jsonb_agg(
        jsonb_build_object('questionnaire_id', aa.questionnaire_id, 'band', aa.band)
        order by aa.completed_at
      )
      from public.assessment_attempts aa
      where aa.learner_id = p_learner_id
        and aa.shared_with_parent
        and aa.completed_at is not null
        and (aa.completed_at at time zone 'Africa/Johannesburg')::date between v_monday and v_sunday
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges for the functions created in this file
-- ---------------------------------------------------------------------------

revoke execute on function
  public.guard_subject_mark(),
  public.activity_subject(text, uuid),
  public.my_progress(),
  public.analytics_event_props(),
  public.analytics_client_events(),
  public.analytics_client_daily_limit(),
  public.analytics_recent_count(),
  public.guard_analytics_event(),
  public.track_server_event(uuid, text, jsonb),
  public.track_user_registered(),
  public.track_consent(),
  public.track_study_task(),
  public.track_study_session(),
  public.track_goal(),
  public.track_streak(),
  public.track_parent_link(),
  public.track_purchase(),
  public.analytics_min_group_size(),
  public.admin_event_counts(date, date),
  public.planner_activity_keys(),
  public.parent_weekly_summary(uuid, date)
from public, anon, authenticated;

-- my_progress() runs with the caller's rights, so the helpers it and the analytics guard call
-- are granted too; they only read the caller's own rows, a fixed list or a count.
grant execute on function
  public.activity_subject(text, uuid),
  public.my_progress(),
  public.analytics_event_props(),
  public.analytics_client_events(),
  public.analytics_client_daily_limit(),
  public.analytics_recent_count(),
  public.admin_event_counts(date, date),
  public.parent_weekly_summary(uuid, date)
to authenticated;

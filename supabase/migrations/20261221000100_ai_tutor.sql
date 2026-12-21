-- Sprint 6 AI Tutor (Product Bible 3.10, 7.2, 7.4 and Chapter 8, docs/api-contract.md): the
-- learner's consent status as a function instead of a view, the knowledge base the Tutor may
-- answer from (approved chunks only), the Tutor's server-side settings and daily limit, and the
-- functions the ai-gateway edge function calls to record a turn.
--
-- No lesson text is added here. Chunks are loaded only from content Didi has approved.
--
-- Earlier migrations are already applied to the project and are never edited. Everything for
-- Sprint 6 is in this file.
--
-- Privileges: every function created here is revoked from public, anon and authenticated at the
-- end of this file, and granted to authenticated only when the app or the gateway calls it with
-- the learner's session. Add any new grant to the expected list in supabase/tests/rls.test.ts.

-- ---------------------------------------------------------------------------
-- Consent status: a function, so the Supabase linter no longer flags a security definer view
-- ---------------------------------------------------------------------------

drop view public.my_consent_status;

-- Learners see only the status of their own consent requests, never the parent contact.
create function public.my_consent_status()
returns table (id uuid, status text, given_at timestamptz, withdrawn_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.status, c.given_at, c.withdrawn_at
  from public.parental_consents c
  where c.learner_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- Knowledge base (Product Bible 8.4 step 6): chunks of approved content only
-- ---------------------------------------------------------------------------

-- A chunk is retrievable only when it is approved, its content row is approved and it belongs to
-- the content row's current version. Retrieval is by keywords for now; the embedding column stays
-- empty until Didi chooses the model provider.
alter table public.kb_chunks
  add column position smallint not null default 1 check (position >= 1),
  add column source_label text check (char_length(source_label) between 1 and 40),
  add column status text not null default 'draft'
    check (status in ('draft', 'approved', 'retired')),
  add column approved_by uuid references auth.users (id) on delete set null,
  add column approved_at timestamptz,
  add column created_at timestamptz not null default now(),
  add column search tsvector generated always as (
    to_tsvector(
      case when language = 'af' then 'simple'::regconfig else 'english'::regconfig end,
      text
    )
  ) stored,
  add constraint kb_chunks_text_length check (char_length(text) between 1 and 4000),
  add constraint kb_chunks_position_unique unique (content_id, content_version, language, position);

create index kb_chunks_search_idx on public.kb_chunks using gin (search);
create index kb_chunks_content_idx on public.kb_chunks (content_id, content_version);

-- A chunk can only become approved from approved content at its current version, with a source
-- label the app can show ("MLS 14").
create function public.guard_kb_chunk()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'approved' then
    if new.source_label is null then
      raise exception 'invalid_input' using errcode = '23514';
    end if;
    if not exists (
      select 1
      from public.content c
      where c.id = new.content_id and c.status = 'approved' and c.version = new.content_version
    ) then
      raise exception 'invalid_input' using errcode = '23514';
    end if;
    if tg_op = 'INSERT' or old.status is distinct from 'approved' then
      new.approved_at := coalesce(new.approved_at, now());
    end if;
  end if;
  return new;
end;
$$;

create trigger kb_chunks_guard
  before insert or update on public.kb_chunks
  for each row execute function public.guard_kb_chunk();

-- ---------------------------------------------------------------------------
-- Tutor settings (server only): daily limit and retrieval thresholds
-- ---------------------------------------------------------------------------

-- One row per agent, changed by the WS12 team in the SQL editor, never by clients. The daily
-- limit of 20 is a placeholder until Didi sets it (Product Bible Chapter 15, question 20).
create table public.ai_agent_settings (
  agent text primary key check (agent in ('tutor')),
  daily_message_limit integer not null check (daily_message_limit between 0 and 500),
  min_match_share numeric(3, 2) not null check (min_match_share > 0 and min_match_share <= 1),
  max_chunks smallint not null check (max_chunks between 1 and 10),
  updated_at timestamptz not null default now()
);

alter table public.ai_agent_settings enable row level security;
revoke all on public.ai_agent_settings from anon, authenticated;

insert into public.ai_agent_settings (agent, daily_message_limit, min_match_share, max_chunks)
values ('tutor', 20, 0.5, 4);

create trigger ai_agent_settings_set_updated_at before update on public.ai_agent_settings
  for each row execute function public.set_updated_at();

-- What kind of reply an assistant message is. Only 'answer' carries model text; the others are
-- fixed replies the app shows from its English and Afrikaans strings.
alter table public.ai_messages
  add column reply_kind text check (
    reply_kind in (
      'answer',
      'no_lessons',
      'no_content',
      'not_configured',
      'support',
      'refused_fabrication',
      'refused_assignment'
    )
  ),
  add constraint ai_messages_reply_kind_role check ((role = 'assistant') = (reply_kind is not null)),
  add constraint ai_messages_text_length check (char_length(text) between 1 and 4000);

create index ai_messages_created_idx on public.ai_messages (created_at);

-- ---------------------------------------------------------------------------
-- Tutor functions
-- ---------------------------------------------------------------------------

create function public.tutor_settings()
returns public.ai_agent_settings
language sql
stable
security definer
set search_path = ''
as $$
  select s.* from public.ai_agent_settings s where s.agent = 'tutor';
$$;

-- Questions the caller asked the Tutor today (South African day).
create function public.tutor_questions_today()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.ai_messages m
  join public.ai_conversations c on c.id = m.conversation_id
  where c.learner_id = auth.uid()
    and m.role = 'learner'
    and (m.created_at at time zone 'Africa/Johannesburg')::date = public.sa_today();
$$;

-- The chunks the caller may retrieve in one language: approved, from approved content at its
-- current version, and readable by the caller's tier (can_read_content_body).
create function public.tutor_chunks(p_language text)
returns setof public.kb_chunks
language sql
stable
security definer
set search_path = ''
as $$
  select k.*
  from public.kb_chunks k
  join public.content c on c.id = k.content_id
  where k.language = p_language
    and k.status = 'approved'
    and c.status = 'approved'
    and k.content_version = c.version
    and public.can_read_content_body(c.id);
$$;

-- Words a question shares with almost every chunk, so they never count as a match. The English
-- list adds to Postgres's own English stop words; Afrikaans has no built-in list.
create function public.tutor_ignored_words(p_language text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_language = 'af' then array[
      'die', 'n', 'en', 'is', 'in', 'van', 'het', 'nie', 'wat', 'om', 'te', 'op', 'vir', 'met',
      'dat', 'ek', 'jy', 'my', 'jou', 'hy', 'sy', 'ons', 'hulle', 'dit', 'was', 'sal', 'kan',
      'moet', 'wil', 'by', 'as', 'aan', 'of', 'maar', 'ook', 'so', 'hoe', 'waar', 'wanneer',
      'hoekom', 'waarom', 'wie', 'watter', 'word', 'oor', 'na', 'uit', 'tot', 'asb',
      'asseblief', 'verduidelik', 'help', 'studeer', 'les', 'lesse', 'vraag', 'boek', 'ws12',
      'tutor', 'mls'
    ]
    else array[
      'explain', 'help', 'studi', 'lesson', 'question', 'book', 'ws12', 'tutor', 'pleas', 'tell',
      'mean', 'mls', 'can', 'get', 'know', 'want', 'need'
    ]
  end;
$$;

-- The question's search words: stemmed for English, lower case for Afrikaans, without the
-- ignored words.
create function public.tutor_query_words(p_question text, p_language text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct w.word order by w.word), '{}')
  from unnest(
    tsvector_to_array(
      to_tsvector(
        case when p_language = 'af' then 'simple'::regconfig else 'english'::regconfig end,
        coalesce(p_question, '')
      )
    )
  ) as w(word)
  where w.word <> all (public.tutor_ignored_words(p_language))
    and char_length(w.word) > 1
    and w.word !~ '^[0-9]+$';
$$;

-- Retrieval for the Tutor (Product Bible 7.4). Returns how many chunks the caller could retrieve
-- in this language at all, and the most relevant ones: a chunk is relevant only when it holds at
-- least min_match_share of the question's search words. Nothing relevant gives an empty list,
-- which the gateway answers with "I don't know".
create function public.retrieve_tutor_content(p_question text, p_language text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.ai_agent_settings := public.tutor_settings();
  v_words text[];
  v_needed integer;
  v_available integer;
  v_chunks jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if not public.has_consent() then
    raise exception 'consent_required';
  end if;
  if p_language is null or p_language not in ('en', 'af') then
    raise exception 'invalid_input';
  end if;
  if p_question is null or char_length(btrim(p_question)) not between 1 and 1000 then
    raise exception 'invalid_input';
  end if;

  select count(*)::integer into v_available from public.tutor_chunks(p_language);

  v_words := public.tutor_query_words(p_question, p_language);
  v_needed := greatest(1, ceil(cardinality(v_words) * v_settings.min_match_share)::integer);

  if v_available = 0 or cardinality(v_words) = 0 then
    return jsonb_build_object('available', v_available, 'chunks', '[]'::jsonb);
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', ranked.id,
        'content_id', ranked.content_id,
        'source_label', ranked.source_label,
        'text', ranked.text
      )
      order by ranked.matched desc, ranked.rank desc, ranked.source_label, ranked.position
    ),
    '[]'::jsonb
  )
  into v_chunks
  from (
    select
      k.id,
      k.content_id,
      k.source_label,
      k.text,
      k.position,
      m.matched,
      ts_rank(k.search, q.query) as rank
    from public.tutor_chunks(p_language) k
    cross join lateral (
      select array_to_string(
        array(select quote_literal(word) from unnest(v_words) as word),
        ' | '
      )::tsquery as query
    ) q
    cross join lateral (
      select count(*)::integer as matched
      from unnest(v_words) as word
      where word = any (tsvector_to_array(k.search))
    ) m
    where k.search @@ q.query and m.matched >= v_needed
    order by m.matched desc, rank desc, k.source_label, k.position
    limit v_settings.max_chunks
  ) ranked;

  return jsonb_build_object('available', v_available, 'chunks', v_chunks);
end;
$$;

-- What the Tutor screen shows before the first question: whether any approved content exists in
-- the learner's language, and the daily limit with what is used today.
create function public.tutor_status(p_language text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.ai_agent_settings := public.tutor_settings();
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if not public.has_consent() then
    raise exception 'consent_required';
  end if;
  if p_language is null or p_language not in ('en', 'af') then
    raise exception 'invalid_input';
  end if;

  return jsonb_build_object(
    'has_content', exists (select 1 from public.tutor_chunks(p_language)),
    'daily_limit', v_settings.daily_message_limit,
    'used_today', public.tutor_questions_today()
  );
end;
$$;

-- Starts a Tutor turn for the caller: checks consent and the daily limit, opens or continues the
-- conversation and saves the question. Turns are counted under a lock so two at once cannot pass
-- the limit together. Returns the ids and the learner's grade, which is all the gateway sends to
-- a model besides the question and the language (no name, no ids).
create function public.tutor_begin_turn(p_conversation_id uuid, p_question text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_learner uuid := auth.uid();
  v_settings public.ai_agent_settings := public.tutor_settings();
  v_used integer;
  v_conversation uuid := p_conversation_id;
  v_message uuid;
  v_question text := btrim(coalesce(p_question, ''));
begin
  if v_learner is null then
    raise exception 'not_signed_in';
  end if;
  if not public.has_consent() then
    raise exception 'consent_required';
  end if;
  if char_length(v_question) not between 1 and 1000 then
    raise exception 'invalid_input';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('tutor_turn:' || v_learner::text, 0));

  v_used := public.tutor_questions_today();
  if v_used >= v_settings.daily_message_limit then
    raise exception 'rate_limited';
  end if;

  if v_conversation is null then
    insert into public.ai_conversations (learner_id, agent)
    values (v_learner, 'tutor')
    returning id into v_conversation;
  elsif not exists (
    select 1 from public.ai_conversations c
    where c.id = v_conversation and c.learner_id = v_learner and c.agent = 'tutor'
  ) then
    raise exception 'not_found';
  end if;

  insert into public.ai_messages (conversation_id, role, text)
  values (v_conversation, 'learner', v_question)
  returning id into v_message;

  return jsonb_build_object(
    'conversation_id', v_conversation,
    'question_id', v_message,
    'used_today', v_used + 1,
    'daily_limit', v_settings.daily_message_limit,
    'grade', (select p.grade from public.profiles p where p.id = v_learner)
  );
end;
$$;

-- Saves the Tutor's reply to a question (service role only, so a learner can never write an
-- assistant message). An answer must name at least one source, and every source must be a chunk
-- the Tutor may retrieve; fixed replies carry no sources and no model text. A support reply
-- flags the question for review (Product Bible 7.4).
create function public.tutor_record_reply(
  p_question_id uuid,
  p_kind text,
  p_text text,
  p_source_chunk_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conversation uuid;
  v_sources uuid[] := coalesce(p_source_chunk_ids, '{}');
  v_reply uuid;
begin
  select m.conversation_id into v_conversation
  from public.ai_messages m
  where m.id = p_question_id and m.role = 'learner';
  if v_conversation is null then
    raise exception 'not_found';
  end if;

  if p_kind is null or p_kind not in (
    'answer',
    'no_lessons',
    'no_content',
    'not_configured',
    'support',
    'refused_fabrication',
    'refused_assignment'
  ) then
    raise exception 'invalid_input';
  end if;

  if p_kind = 'answer' then
    if cardinality(v_sources) = 0 or p_text is null or char_length(btrim(p_text)) = 0 then
      raise exception 'invalid_input';
    end if;
    if exists (
      select 1
      from unnest(v_sources) as s(id)
      where not exists (
        select 1
        from public.kb_chunks k
        join public.content c on c.id = k.content_id
        where k.id = s.id
          and k.status = 'approved'
          and c.status = 'approved'
          and k.content_version = c.version
      )
    ) then
      raise exception 'invalid_input';
    end if;
  elsif cardinality(v_sources) > 0 then
    raise exception 'invalid_input';
  end if;

  if p_kind = 'support' then
    update public.ai_messages set flagged = true where id = p_question_id;
  end if;

  insert into public.ai_messages (conversation_id, role, text, source_chunk_ids, reply_kind)
  values (
    v_conversation,
    'assistant',
    case when p_kind = 'answer' then btrim(p_text) else p_kind end,
    v_sources,
    p_kind
  )
  returning id into v_reply;

  return v_reply;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges for the functions created in this file
-- ---------------------------------------------------------------------------

revoke execute on function
  public.my_consent_status(),
  public.guard_kb_chunk(),
  public.tutor_settings(),
  public.tutor_questions_today(),
  public.tutor_chunks(text),
  public.tutor_ignored_words(text),
  public.tutor_query_words(text, text),
  public.retrieve_tutor_content(text, text),
  public.tutor_status(text),
  public.tutor_begin_turn(uuid, text),
  public.tutor_record_reply(uuid, text, text, uuid[])
from public, anon, authenticated;

-- The helpers stay ungranted: they run inside the security definer functions below. The gateway
-- calls retrieve_tutor_content and tutor_begin_turn with the learner's session, and
-- tutor_record_reply with the service role.
grant execute on function
  public.my_consent_status(),
  public.retrieve_tutor_content(text, text),
  public.tutor_status(text),
  public.tutor_begin_turn(uuid, text)
to authenticated;

grant execute on function public.tutor_record_reply(uuid, text, text, uuid[]) to service_role;

-- Sprint 6 QA round 1 follow-up: changing the text of an approved knowledge base chunk sends it
-- back to draft, so text that nobody approved can never be retrieved by the Tutor. It must be
-- approved again (status set to 'approved') after review.
--
-- 20261221000100_ai_tutor.sql is not edited; this replaces guard_kb_chunk() and keeps its
-- privileges (none for clients).

create or replace function public.guard_kb_chunk()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
    and old.status = 'approved'
    and new.status = 'approved'
    and (
      new.text is distinct from old.text
      or new.language is distinct from old.language
      or new.content_id is distinct from old.content_id
      or new.content_version is distinct from old.content_version
    )
  then
    new.status := 'draft';
    new.approved_at := null;
    new.approved_by := null;
    return new;
  end if;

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

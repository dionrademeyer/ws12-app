-- Sprint 2 QA note: the trial must be before the final, also for a direct write to
-- learner_exam_dates (save_onboarding and update_profile already check it).
--
-- The check runs at the end of the transaction, so a client may move both dates in one
-- transaction (for example the trial and the final both a month later) without tripping over
-- the halfway state. It compares a trial and a final with the same subject, and the general
-- dates (subject null) with each other. A per-learner lock stops two transactions from each
-- writing one side of a bad pair at the same time.

create function public.check_learner_exam_date_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('learner_exam_dates:' || new.learner_id::text));

  if exists (
    select 1
    from public.learner_exam_dates trial
    join public.learner_exam_dates final
      on final.learner_id = trial.learner_id
      and final.subject_id is not distinct from trial.subject_id
      and final.kind = 'final'
    where trial.learner_id = new.learner_id
      and trial.kind = 'trial'
      and trial.starts_on >= final.starts_on
  ) then
    raise exception 'invalid_input' using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger learner_exam_dates_trial_before_final
  after insert or update of kind, subject_id, starts_on, learner_id
  on public.learner_exam_dates
  deferrable initially deferred
  for each row execute function public.check_learner_exam_date_order();

revoke execute on function public.check_learner_exam_date_order() from public, anon, authenticated;

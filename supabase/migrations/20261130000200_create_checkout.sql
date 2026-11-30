-- create-checkout (Product Bible 2.3 and 9.2): the price of a checkout comes from the products
-- table on the server, never from the browser. The create-checkout edge function calls this with
-- the caller's session, then builds the PayFast sandbox form or the Stripe test mode session.
--
-- No product rows or prices are added here. Prices are set by Didi only.

-- The active product for a paid tier, and the email the payment webhooks will match.
-- The caller must be signed in, have a verified email (so the payment can be matched to the
-- account) and be an adult or have parental consent (the email goes to the payment provider).
-- A tier with no active product, or with more than one, gives not_found rather than a guess.
create function public.checkout_product(p_tier text)
returns table (product_code text, tier text, price_cents integer, buyer_email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if p_tier is null or p_tier not in ('r99', 'r199', 'r349') then
    raise exception 'invalid_input';
  end if;

  select public.normalize_contact(u.email) into v_email
  from auth.users u
  where u.id = v_uid and u.email_confirmed_at is not null;
  if coalesce(v_email, '') = '' then
    raise exception 'email_not_verified';
  end if;
  if not public.has_consent() then
    raise exception 'consent_required';
  end if;

  select count(*)::integer into v_count
  from public.products p
  where p.tier = p_tier and p.active;
  if v_count <> 1 then
    raise exception 'not_found';
  end if;

  return query
  select p.code, p.tier, p.price_cents, v_email
  from public.products p
  where p.tier = p_tier and p.active;
end;
$$;

revoke execute on function public.checkout_product(text) from public, anon, authenticated;
grant execute on function public.checkout_product(text) to authenticated;

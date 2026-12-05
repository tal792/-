-- פידבק – "נראה לאחרונה": מתעדכן כשהאפליקציה נפתחת (לכל היותר פעם בדקה). "מחוברים עכשיו" – Realtime Presence בערוץ online.
alter table public.profiles add column if not exists last_seen timestamptz;
create or replace function public.touch_seen() returns void
language sql security definer set search_path = public as $$
  update profiles set last_seen = now() where id = auth.uid();
$$;
revoke execute on function public.touch_seen() from public, anon;
grant execute on function public.touch_seen() to authenticated;

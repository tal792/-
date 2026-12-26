-- תזכורת אילוצים לעובד אחד (מנהל בלבד, רק כל עוד ההגשה לשבוע פתוחה)
create or replace function public.remind_avail(p_user uuid, p_week date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_manager() then raise exception 'רק מנהל שולח תזכורת'; end if;
  if not exists (select 1 from profiles where id = p_user and active) then raise exception 'העובד לא נמצא'; end if;
  if (now() at time zone 'Asia/Jerusalem')::date > p_week - 5 then raise exception 'הגשת האילוצים לשבוע הזה כבר נסגרה'; end if;
  perform push_notify(array[p_user], '📅 תזכורת: אילוצים', 'עוד לא הגשת אילוצים לשבוע '||to_char(p_week,'DD/MM')||'. אפשר עד '||to_char(p_week-5,'DD/MM')||' בחצות', './#shifts');
end $$;
revoke execute on function public.remind_avail(uuid, date) from public, anon;
grant execute on function public.remind_avail(uuid, date) to authenticated;

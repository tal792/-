-- פידבק – פוש יומי ב-19:00 (שעון ישראל) על משלוחים שיום האספקה שלהם הגיע ועדיין לא סומנו "נמסר". לשליח: כמה נשארו לו; למנהל: סיכום לפי שליח.
create function public.remind_undelivered(p_now timestamp default (now() at time zone 'Asia/Jerusalem')) returns int
language plpgsql security definer set search_path = public as $$
declare d date := p_now::date; r record; tot int := 0; txt text := '';
begin
  if extract(hour from p_now) <> 19 then return 0; end if;
  for r in
    select j.courier_id, p.full_name, coalesce(p.active, false) act, count(*) n, count(*) filter (where j.delivery_date < d) old, count(*) filter (where j.status = 'failed') bad
      from delivery_jobs j left join profiles p on p.id = j.courier_id
      where j.status not in ('delivered', 'cancelled') and (j.delivery_date <= d or (j.delivery_date is null and (j.ready_at at time zone 'Asia/Jerusalem')::date <= d))
      group by 1, 2, 3 order by count(*) desc
  loop
    tot := tot + r.n; txt := txt || case when txt = '' then '' else ' · ' end || coalesce(split_part(r.full_name, ' ', 1), 'בלי שליח') || ' ' || r.n;
    if r.act then
      perform push_notify(array[r.courier_id], case when r.n = 1 then '⚠️ נשאר משלוח אחד פתוח' else '⚠️ נשארו ' || r.n || ' משלוחים פתוחים' end, 'לסמן "נמסר" או "לא נמסר"' || case when r.old > 0 then '. מתוכם ' || r.old || ' מימים קודמים' else '' end, './#home');
    end if;
  end loop;
  if tot = 0 then return 0; end if;
  perform push_notify(array(select id from profiles where role = 'manager' and active and not hidden), case when tot = 1 then '⚠️ משלוח אחד לא נמסר' else '⚠️ ' || tot || ' משלוחים לא נמסרו' end, txt || ' · לחיצה כדי לטפל', './#deliv');
  return tot;
end $$;
revoke execute on function public.remind_undelivered(timestamp) from public, anon, authenticated;
-- 16:00 ו-17:00 UTC = 19:00 בקיץ ובחורף; הפונקציה פועלת רק כשהשעה בישראל 19. בשבת לא נשלח
select cron.schedule('feedback-undelivered-1900', '0 16,17 * * 0-5', 'select public.remind_undelivered()');

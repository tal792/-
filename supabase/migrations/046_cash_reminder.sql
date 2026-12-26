-- פוש ב-14:00 (שעון ישראל) למי שבמשמרת, מסומן must_clock, והקופה בסניף שלו עוד לא נספרה
create or replace function public.remind_cash(p_now timestamp default (now() at time zone 'Asia/Jerusalem')) returns int
language plpgsql security definer set search_path = public as $$
declare u uuid[];
begin
  if extract(hour from p_now) <> 14 then return 0; end if;
  select array_agg(distinct p.id) into u from profiles p join attendance a on a.user_id = p.id and a.clock_out is null
    where p.active and p.must_clock
      and not exists (select 1 from cash_counts c where c.day = p_now::date and c.branch_id is not distinct from a.branch_id);
  if u is null then return 0; end if;
  perform push_notify(u, '💰 סופרים קופה', 'השעה 14:00. צריך לספור את הקופה ולרשום את הסכום. האפליקציה נעולה עד הספירה.', './#home');
  return array_length(u, 1);
end $$;
revoke execute on function public.remind_cash(timestamp) from public, anon, authenticated;
-- 11:00 ו-12:00 UTC = 14:00 בקיץ ובחורף; הפונקציה פועלת רק כשהשעה בישראל 14
select cron.schedule('feedback-cash-1400', '0 11,12 * * *', 'select public.remind_cash()');

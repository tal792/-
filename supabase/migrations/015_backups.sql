-- גיבוי שבועי: כל טבלאות public (חוץ מסודות ומנויי פוש) לקובץ JSON בדלי פרטי backups. רק מנהל מוריד.
create or replace function public.backup_snapshot()
returns jsonb language plpgsql security definer set search_path = public as $$
declare t text; out jsonb := '{}'; rows jsonb;
begin
  for t in select table_name from information_schema.tables
           where table_schema = 'public' and table_type = 'BASE TABLE'
             and table_name not in ('app_secrets', 'push_subscriptions', 'push_sent') order by 1 loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.%I x', t) into rows;
    out := out || jsonb_build_object(t, rows);
  end loop;
  return jsonb_build_object('created_at', now(), 'tables', out);
end $$;
revoke execute on function public.backup_snapshot() from public, anon, authenticated;
grant execute on function public.backup_snapshot() to service_role;

insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do nothing;
drop policy if exists "backups: manager read" on storage.objects;
create policy "backups: manager read" on storage.objects for select to authenticated
  using (bucket_id = 'backups' and public.is_manager());

-- כל שבת ב-02:17 UTC
select cron.unschedule('feedback-backup') where exists (select 1 from cron.job where jobname = 'feedback-backup');
select cron.schedule('feedback-backup', '17 2 * * 6', $$
  select net.http_post(url := 'https://bwayjtxstzsslzsiptzv.supabase.co/functions/v1/backup',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from public.app_secrets where key = 'cron')),
    body := '{}'::jsonb, timeout_milliseconds := 60000)
$$);

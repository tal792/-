\set QUIET 1
\t on
\pset format unaligned
create function pg_temp.t(lbl text, got text, want text) returns text language sql as $$ select case when coalesce(got,'null') like want then 'ok   ' else 'FAIL ' end||lbl||' → '||coalesce(got,'null') $$;
create table push_log(id serial, u uuid[], title text, body text, url text);
create or replace function push_notify(p_users uuid[],p_title text,p_body text,p_url text default './#home',p_exclude text default null) returns void language sql as $$ insert into push_log(u,title,body,url) values(p_users,p_title,p_body,p_url) $$;
\set d1 '''00000000-0000-0000-0000-000000000004'''
\set d2 '''00000000-0000-0000-0000-000000000005'''
select pg_temp.t('nothing open', remind_undelivered('2027-01-05 19:00')::text,'0');
select pg_temp.t('no push', count(*)::text,'0') from push_log;
insert into shipments(id,branch_id,status,created_by) overriding system value select n,1,'pending',null from generate_series(1,9) n;
insert into delivery_jobs(shipment_id,courier_id,status,delivery_date,ready_at) values
 (1,:d1,'ready','2027-01-05','2027-01-04'),(2,:d1,'failed','2027-01-05','2027-01-04'),(3,:d1,'out','2027-01-03','2027-01-02'),(4,:d1,'delivered','2027-01-05','2027-01-04'),(5,:d1,'cancelled','2027-01-05','2027-01-04'),
 (6,:d1,'ready','2027-01-06','2027-01-05'),(7,:d2,'ready',null,'2027-01-05 08:00+02'),(8,null,'ready','2027-01-05','2027-01-04'),(9,:d2,'ready',null,'2027-01-06 08:00+02');
select pg_temp.t('wrong hour', remind_undelivered('2027-01-05 18:59')::text,'0');
select pg_temp.t('counts open only', remind_undelivered('2027-01-05 19:00')::text,'5');
select pg_temp.t('three pushes', count(*)::text,'3') from push_log;
select pg_temp.t('courier 1', title||'|'||body||'|'||url,'⚠️ נשארו 3 משלוחים פתוחים|%מתוכם 1 מימים קודמים|./#home') from push_log where u=array[:d1::uuid];
select pg_temp.t('courier 2 no old', title||'|'||body,'⚠️ נשאר משלוח אחד פתוח|לסמן "נמסר" או "לא נמסר"') from push_log where u=array[:d2::uuid];
select pg_temp.t('manager', title||'|'||body||'|'||url,'⚠️ 5 משלוחים לא נמסרו|driver1 3 · %בלי שליח 1%|./#deliv') from push_log where u=array['00000000-0000-0000-0000-000000000001'::uuid];
update profiles set active=false where id=:d2; truncate push_log;
select pg_temp.t('inactive courier skipped', remind_undelivered('2027-01-05 19:30')::text,'5');
select pg_temp.t('manager still told', count(*)::text,'2') from push_log;
select pg_temp.t('employees cannot run', has_function_privilege('authenticated','remind_undelivered(timestamp)','execute')::text,'false');

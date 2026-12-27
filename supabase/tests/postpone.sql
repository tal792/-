\set QUIET 1
create function pg_temp.as_(u int) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-00000000000'||u)::text,false); end $$;
create function pg_temp.t(lbl text, u int, q text, want text) returns text language plpgsql as $$ declare x text; begin
 perform pg_temp.as_(u); set local role authenticated; begin execute q into x; exception when others then x := 'ERR '||sqlerrm; end; reset role;
 return case when coalesce(x,'null') like want then 'ok   ' else 'FAIL ' end||lbl||' → '||coalesce(x,'null'); end $$;
grant usage on schema pg_temp to authenticated;
\t on
\pset format unaligned
\set d '''00000000-0000-0000-0000-000000000004'''
select pg_temp.t('create '||n,2,format($$insert into shipments(branch_id,created_by,customer_name,delivery_date,cash_due) values(1,auth.uid(),'לקוח %s',current_date,369) returning id$$,n),n::text) from generate_series(1,5) n;
select pg_temp.t('add pickup',2,$$select returns_add(1,'[{"kind":"credit","product":"שק ישן","qty":1,"reason":"פגום"}]')$$,'%');
select pg_temp.t('ready '||n,3,format($$select shipment_mark_ready(%s,%L,1)$$,n,:d),'') from generate_series(1,5) n;
select pg_temp.t('job ids = ship ids',1,$$select bool_and(id=shipment_id) from delivery_jobs$$,'true');
select pg_temp.t('pickup on job',1,$$select job_id||status from returns$$,'1pending');
select pg_temp.t('warehouse cannot',3,$$select delivery_postpone(1,'x',current_date+2)$$,'ERR רק מנהל%');
select pg_temp.t('courier cannot',4,$$select delivery_postpone(1,'x',current_date+2)$$,'ERR רק מנהל%');
select pg_temp.t('shop cannot',2,$$select delivery_postpone(1,'x',current_date+2)$$,'ERR רק מנהל%');
select pg_temp.t('job_resume blocked',1,$$select job_resume(1,current_date,'x','x')$$,'ERR permission%');
select pg_temp.t('direct update blocked',1,$$update delivery_jobs set delivery_date=current_date+9 where id=1 returning id$$,'%');
select pg_temp.t('...and changed nothing',1,$$select delivery_date=current_date from delivery_jobs where id=1$$,'true');
select pg_temp.t('needs reason',1,$$select delivery_postpone(1,' ',current_date+2)$$,'ERR חובה%');
select pg_temp.t('needs date',1,$$select delivery_postpone(1,'x')$$,'ERR צריך לבחור יום%');
select pg_temp.t('past date',1,$$select delivery_postpone(1,'x',current_date-3)$$,'ERR צריך לבחור יום%');
select pg_temp.t('same date',1,$$select delivery_postpone(1,'x',current_date)$$,'ERR זה כבר%');
select pg_temp.t('unknown job',1,$$select delivery_postpone(99,'x',current_date+1)$$,'ERR המשלוח לא נמצא');
select pg_temp.t('postpone by date',1,$$select delivery_postpone(1,'הלקוח ביקש',current_date+2)$$,'');
select pg_temp.t('job moved',4,$$select status||(delivery_date-current_date)||packages||cash_due from delivery_jobs where id=1$$,'ready21369.00');
select pg_temp.t('pickup moved too',1,$$select status||(pickup_date-current_date)||job_id from returns$$,'pending21');
select pg_temp.t('event logged',1,$$select event_type||reason from delivery_events where job_id=1$$,'postponedהלקוח ביקש');
select pg_temp.t('shipment record untouched',1,$$select status||(delivery_date=current_date) from shipments where id=1$$,'readytrue');
select pg_temp.t('courier out',4,$$select delivery_event(2,'out')$$,'out');
select pg_temp.t('postpone after out resets',1,$$select delivery_postpone(2,'x',current_date)$$,'');
select pg_temp.t('ready again',1,$$select status from delivery_jobs where id=2$$,'ready');
-- חסר מוצר
select pg_temp.t('empty products',1,$$select delivery_postpone(1,'x',null,'{}')$$,'ERR צריך לכתוב%');
select pg_temp.t('blank product',1,$$select delivery_postpone(1,'x',null,'{" "}')$$,'ERR צריך לכתוב%');
select pg_temp.t('expected past',1,$$select delivery_postpone(1,'x',null,'{"שק"}',current_date-3)$$,'ERR התאריך%');
select pg_temp.t('missing 2 products',1,$$select delivery_postpone(1,'לא במחסן',null,'{"שק  סלמון","חול"}',current_date+1)$$,'');
select pg_temp.t('off courier list',4,$$select count(*) from delivery_jobs where id=1 and status not in ('delivered','cancelled')$$,'0');
select pg_temp.t('pickup waits, not exception',1,$$select status||coalesce(job_id::text,'-') from returns$$,'pending-');
select pg_temp.t('courier sees no loose pickup',4,$$select count(*) from returns$$,'0');
select pg_temp.t('listed for warehouse',3,$$select string_agg(product||mode,',' order by id) from shipment_shortages where status='open'$$,'שק סלמוןjob,חולjob');
select pg_temp.t('no double postpone',1,$$select delivery_postpone(1,'x',current_date+4)$$,'ERR המשלוח כבר ממתין%');
select pg_temp.t('courier cannot deliver',4,$$select delivery_event(1,'delivered',p_cash=>369)$$,'ERR המשלוח כבר נסגר');
select pg_temp.t('first arrived: waits',3,$$select shortage_arrived('{1}',current_date+3)$$,'0');
select pg_temp.t('bad packages',3,$$select shortage_arrived('{2}',current_date+3,'{"1":"abc"}')$$,'ERR צריך מספר%');
select pg_temp.t('zero packages',3,$$select shortage_arrived('{2}',current_date+3,'{"1":0}')$$,'ERR צריך מספר%');
select pg_temp.t('second arrived: back',3,$$select shortage_arrived('{2}',current_date+3,'{"1":2}')$$,'1');
select pg_temp.t('courier has it, 2 packages, full cash',4,$$select status||(delivery_date-current_date)||packages||cash_due from delivery_jobs where id=1$$,'ready32369.00');
select pg_temp.t('pickup back with it',4,$$select status||job_id||(pickup_date-current_date) from returns$$,'pending13');
select pg_temp.t('still one job',1,$$select count(*) from delivery_jobs where shipment_id=1$$,'1');
select pg_temp.t('no new shipment',1,$$select count(*) from shipments$$,'5');
-- משימה שכבר בוטלה (כמו המקרה האמיתי)
select pg_temp.t('cancel job 1',1,$$select delivery_event(1,'cancelled','x')$$,'cancelled');
select pg_temp.t('pickup exception',1,$$select status from returns$$,'exception');
select pg_temp.t('cancelled can wait for product',1,$$select delivery_postpone(1,'לא במחסן',null,'{"שק"}')$$,'');
select pg_temp.t('old client call works (2 args)',3,$$select shortage_arrived(array(select id from shipment_shortages where status='open'),current_date+1)$$,'1');
select pg_temp.t('restored incl. pickup',4,$$select j.status||j.packages||r.status from delivery_jobs j join returns r on r.job_id=j.id where j.id=1$$,'ready2pending');
select pg_temp.t('cancel job 3',1,$$select delivery_event(3,'cancelled','x')$$,'cancelled');
select pg_temp.t('cancelled back by date',1,$$select delivery_postpone(3,'חזר',current_date)$$,'');
select pg_temp.t('job 3 ready',1,$$select status from delivery_jobs where id=3$$,'ready');
-- הלקוח ויתר
select pg_temp.t('wait 4',1,$$select delivery_postpone(4,'x',null,'{"שק"}')$$,'');
select pg_temp.t('cancel needs cash',1,$$select shortage_cancel((select max(id) from shipment_shortages),'ויתר',current_date+1)$$,'ERR צריך לאשר%');
select pg_temp.t('cancel too high',1,$$select shortage_cancel((select max(id) from shipment_shortages),'ויתר',current_date+1,900)$$,'ERR הסכום%');
select pg_temp.t('cancel ok',1,$$select shortage_cancel((select max(id) from shipment_shortages),'ויתר',current_date+1,89)$$,'');
select pg_temp.t('job back w/ 89 and note',4,$$select status||cash_due||notes from delivery_jobs where id=4$$,'ready89.00בלי שק (בוטל)');
select pg_temp.t('shipment still locked',1,$$update shipments set notes='x' where id=4 returning id$$,'ERR משלוח שהוכן נעול%');
-- נמסר = נעול
select pg_temp.t('deliver 5',4,$$select delivery_event(5,'delivered',p_cash=>369)$$,'delivered');
select pg_temp.t('delivered cannot postpone',1,$$select delivery_postpone(5,'x',current_date+1)$$,'ERR המשלוח כבר נמסר');
select pg_temp.t('delivered cannot wait',1,$$select delivery_postpone(5,'x',null,'{"שק"}')$$,'ERR המשלוח כבר נמסר');
select pg_temp.t('activity logged',1,$$select count(*)>5 from activity_log where action='shortage.postpone'$$,'true');

\set QUIET 1
create function pg_temp.as_(u int) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-00000000000'||u)::text,false); end $$;
create function pg_temp.t(lbl text, u int, q text, want text) returns text language plpgsql as $$ declare x text; begin
 perform pg_temp.as_(u); set local role authenticated; begin execute q into x; exception when others then x := 'ERR '||sqlerrm; end; reset role;
 return case when coalesce(x,'null') like want then 'ok   ' else 'FAIL ' end||lbl||' → '||coalesce(x,'null'); end $$;
grant usage on schema pg_temp to authenticated;
\t on
\pset format unaligned
\set d '''00000000-0000-0000-0000-000000000004'''
select pg_temp.t('create '||n,2,format($$insert into shipments(branch_id,created_by,customer_name,address,city,routing,delivery_date,cash_due) values(1,auth.uid(),'לקוח %s','רחוב 1','עיר','ימינה',current_date,369) returning id$$,n),n::text) from generate_series(1,6) n;
select pg_temp.t('shop creates to branch',2,$$insert into shipments(branch_id,created_by,customer_name,address,city,routing,to_branch) values(1,auth.uid(),'א','רחוב 9','עיר','שמאלה',1) returning id$$,'7');
select pg_temp.t('address set by server',2,$$select address||'|'||city||'|'||coalesce(routing,'-') from shipments where id=7$$,'סניף פידבק|סניף א|-');
select pg_temp.t('unknown branch',2,$$insert into shipments(branch_id,created_by,to_branch) values(1,auth.uid(),99) returning id$$,'ERR הסניף לא נמצא');
select pg_temp.t('external drops branch',2,$$insert into shipments(branch_id,created_by,external,to_branch) values(1,auth.uid(),true,1) returning coalesce(to_branch::text,'-')$$,'-');
select pg_temp.t('ready '||n,3,format($$select shipment_mark_ready(%s,%L,1)$$,n,:d),'') from unnest(array[1,2,3,4,5,7]) n;
select pg_temp.t('job gets branch location',4,$$select to_branch||'|'||lat||'|'||lng||'|'||address from delivery_jobs where shipment_id=7$$,'1|32.7|35.4|סניף פידבק');
select pg_temp.t('regular job unchanged',4,$$select address||city||coalesce(to_branch::text,'-')||coalesce(lat::text,'-') from delivery_jobs where shipment_id=1$$,'רחוב 1עיר--');
select pg_temp.t('role '||u||' blocked',u,$$select shipment_destination(1,1::smallint)$$,'ERR רק מנהל%') from generate_series(2,5) u;
select pg_temp.t('unknown shipment',1,$$select shipment_destination(999,1::smallint)$$,'ERR המשלוח לא נמצא');
select pg_temp.t('unknown branch rpc',1,$$select shipment_destination(1,99::smallint)$$,'ERR הסניף לא נמצא');
select pg_temp.t('external blocked',1,$$select shipment_destination(9,1::smallint)$$,'ERR במשלוח חיצוני%');
select pg_temp.t('needs city',1,$$select shipment_destination(1,null,'רחוב')$$,'ERR צריך לכתוב יישוב');
select pg_temp.t('cash up blocked',1,$$select shipment_destination(1,1::smallint,p_cash=>500)$$,'ERR הסכום%');
select pg_temp.t('cash negative',1,$$select shipment_destination(1,1::smallint,p_cash=>-1)$$,'ERR הסכום%');
update delivery_jobs set lat=1,lng=1,stop_order=3 where shipment_id in (1,2);
select pg_temp.t('to branch',1,$$select shipment_destination(1,1::smallint)$$,'');
select pg_temp.t('job moved, route cleared',4,$$select address||'|'||city||'|'||lat||'|'||coalesce(stop_order::text,'-')||'|'||coalesce(routing,'-')||'|'||cash_due from delivery_jobs where shipment_id=1$$,'סניף פידבק|סניף א|32.7|-|-|369.00');
select pg_temp.t('warehouse record untouched',1,$$select status||address||city||routing||coalesce(to_branch::text,'-') from shipments where id=1$$,'readyרחוב 1עירימינה-');
select pg_temp.t('event logged',1,$$select event_type||'|'||note from delivery_events where job_id=(select id from delivery_jobs where shipment_id=1)$$,'destination|רחוב 1, עיר ← סניף פידבק, סניף א');
select pg_temp.t('activity logged',1,$$select count(*) from activity_log where action='shipment.destination'$$,'1');
select pg_temp.t('same again',1,$$select shipment_destination(1,1::smallint)$$,'ERR זה כבר היעד%');
select pg_temp.t('back to address, cash 0',1,$$select shipment_destination(1,null,'הדס 2','יישוב',0)$$,'');
select pg_temp.t('location cleared for geocode',4,$$select address||city||coalesce(lat::text,'-')||coalesce(to_branch::text,'-')||coalesce(cash_due::text,'-') from delivery_jobs where shipment_id=1$$,'הדס 2יישוב---');
select pg_temp.t('out',4,$$select delivery_event((select id from delivery_jobs where shipment_id=2),'out')$$,'out');
select pg_temp.t('arrived',4,$$select delivery_event((select id from delivery_jobs where shipment_id=2),'arrived')$$,'arrived');
select pg_temp.t('change on the way',1,$$select shipment_destination(2,1::smallint)$$,'');
select pg_temp.t('arrived → out',4,$$select status from delivery_jobs where shipment_id=2$$,'out');
select pg_temp.t('failed',4,$$select delivery_event((select id from delivery_jobs where shipment_id=3),'failed','לא זמין')$$,'failed');
select pg_temp.t('change failed',1,$$select shipment_destination(3,1::smallint)$$,'');
select pg_temp.t('failed → ready',4,$$select status from delivery_jobs where shipment_id=3$$,'ready');
select pg_temp.t('courier delivers',4,$$select delivery_event((select id from delivery_jobs where shipment_id=3),'delivered',p_cash=>369)$$,'delivered');
select pg_temp.t('delivered locked',1,$$select shipment_destination(3,null,'א','ב')$$,'ERR המשלוח כבר נמסר');
select pg_temp.t('before ready',1,$$select shipment_destination(6,1::smallint,p_cash=>100)$$,'');
select pg_temp.t('shipment itself changed',2,$$select to_branch||address||city||cash_due from shipments where id=6$$,'1סניף פידבקסניף א100.00');
select pg_temp.t('before ready: back',1,$$select shipment_destination(6,null,'הדס 2','יישוב')$$,'');
select pg_temp.t('address kept by rule',2,$$select address||city||coalesce(to_branch::text,'-') from shipments where id=6$$,'הדס 2יישוב-');
select pg_temp.t('ready 6',3,format($$select shipment_mark_ready(6,%L,1)$$,:d),'');
select pg_temp.t('job 6 follows',4,$$select address||coalesce(to_branch::text,'-') from delivery_jobs where shipment_id=6$$,'הדס 2-');
-- משלוח השלמה הולך ליעד העדכני
select pg_temp.t('new',2,$$insert into shipments(branch_id,created_by,customer_name,address,city) values(1,auth.uid(),'ה','רחוב 1','עיר') returning id$$,'%');
select pg_temp.t('partial',3,format($$select shortage_open((select max(id) from shipments),'[{"product":"שק חול"}]','partial',null,%L,1)$$,:d),'');
select pg_temp.t('redirect parent',1,$$select shipment_destination((select max(id) from shipments),1::smallint)$$,'');
select pg_temp.t('arrived',3,$$select shortage_arrived(array(select id from shipment_shortages where status='open'),current_date+1)$$,'1');
select pg_temp.t('followup goes to branch',3,$$select to_branch||address from shipments where id=(select max(id) from shipments)$$,'1סניף פידבק');
select pg_temp.t('postpone still works',1,$$select delivery_postpone((select id from delivery_jobs where shipment_id=7),'x',current_date+2)$$,'');
select pg_temp.t('keeps branch',4,$$select to_branch||'|'||lat from delivery_jobs where shipment_id=7$$,'1|32.7');

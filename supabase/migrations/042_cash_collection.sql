-- פידבק – גבייה במזומן אצל השליח (הוחל על הפרויקט 24.12).
-- shipments.cash_due (מהפתק: סכום לא מחוק = לגבות; מחוק = שולם) → delivery_jobs.cash_due בטריגר shipments_to_delivery.
-- delivery_event(..., p_cash): במסירה של משלוח עם cash_due חובה לרשום כמה נגבה → delivery_jobs.cash_collected; פוש למנהל כולל הסכום.
alter table shipments add column if not exists cash_due numeric(10,2) check (cash_due is null or cash_due >= 0);
alter table delivery_jobs add column if not exists cash_due numeric(10,2);
alter table delivery_jobs add column if not exists cash_collected numeric(10,2);

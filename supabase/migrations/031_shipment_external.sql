-- פידבק – משלוח חיצוני: סימון (ברירת מחדל רגיל). מוצג בסגול בלוח המשלוחים, בפוש ובערוץ המשלוחים.
-- (הוחל ב-Supabase כ-033_shipment_external, כולל עדכון chat_shipment_post ו-shipments_created להוספת "🚚 חיצוני")
alter table public.shipments add column if not exists external boolean not null default false;

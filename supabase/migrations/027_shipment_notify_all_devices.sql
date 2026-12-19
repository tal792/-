-- פידבק – משלוח חדש: התראה לכל הטלפונים של כל הצוות, חוץ מהטלפון ששלח (shipments.sent_from = endpoint).
-- push_notify קיבלה פרמטר חמישי p_exclude (ברירת מחדל null); shift-reminders מסנן את ה-endpoint הזה.
alter table public.shipments add column if not exists sent_from text;
-- (גוף push_notify ו-shipments_created הוחלו כ-028/029 ב-Supabase)

-- פידבק – תזכורות הגשת אילוצים: ראשון 18:00, שני 18:00, שלישי 12:00 ו-20:00 (שעון ישראל),
-- רק למי שלא הגיש לשבוע הבא. נשלח ע"י shift-reminders; הטבלה מונעת שליחה כפולה.
create table if not exists public.avail_reminders (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  week_start  date not null,
  slot        text not null,
  sent_at     timestamptz not null default now(),
  primary key (user_id, week_start, slot)
);
alter table public.avail_reminders enable row level security;  -- ללא מדיניות: רק השרת

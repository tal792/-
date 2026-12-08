-- פידבק – סדר ידני של מוצרים ברשימת סחורה (▲▼). ריק = לפי משקל (הכבדים ראשונים).
alter table public.goods_request_items add column if not exists sort integer;

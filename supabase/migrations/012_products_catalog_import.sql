-- פידבק – קטלוג מהאתר: יחידת "סוג/טעם", קטגוריה ומזהה המוצר באתר (לסנכרון ע"י sync-products)
alter table public.products drop constraint if exists products_unit_check;
alter table public.products add constraint products_unit_check check (unit in ('kg','g','l','size','unit','variant'));
alter table public.products add column if not exists category text;
alter table public.products add column if not exists shop_id bigint unique;

-- פידבק – קטלוג מוצרים עם גדלים, וחוסרים לפי מוצר, גודל וכמות
create table if not exists public.products (
  id          bigint generated always as identity primary key,
  name        text not null unique,
  unit        text not null default 'kg' check (unit in ('kg','g','l','size','unit')),
  sizes       text[] not null default '{}',   -- גדלי האריזה, למשל {3,15,20} או {S,M,L}
  active      boolean not null default true,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
alter table public.products enable row level security;
drop policy if exists "products: read" on public.products;
create policy "products: read" on public.products for select to authenticated using (true);
-- כל עובד יכול להוסיף מוצר חדש; עריכה רק למנהל
drop policy if exists "products: anyone adds" on public.products;
create policy "products: anyone adds" on public.products for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "products: manager edits" on public.products;
create policy "products: manager edits" on public.products for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

alter table public.reports add column if not exists product_id bigint references public.products(id) on delete set null;
alter table public.reports add column if not exists size text;
alter table public.reports add column if not exists qty integer check (qty is null or qty > 0);

-- פידבק – ספקים: לכל מוצר מותג וספק; שיוך ספק לפי מותג
create table if not exists public.suppliers (
  id          bigint generated always as identity primary key,
  name        text not null,
  phone       text,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create table if not exists public.supplier_brands (
  brand        text primary key,
  supplier_id  bigint not null references public.suppliers(id) on delete cascade
);
alter table public.products add column if not exists brand text;
alter table public.products add column if not exists supplier_id bigint references public.suppliers(id) on delete set null;
create index if not exists products_brand_idx on public.products (brand);

alter table public.suppliers enable row level security;
alter table public.supplier_brands enable row level security;
drop policy if exists "suppliers: manager" on public.suppliers;
create policy "suppliers: manager" on public.suppliers for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists "supplier_brands: manager" on public.supplier_brands;
create policy "supplier_brands: manager" on public.supplier_brands for all to authenticated using (public.is_manager()) with check (public.is_manager());

-- מוצר בלי ספק מקבל את הספק של המותג שלו (רץ אחרי סנכרון מהאתר)
create or replace function public.apply_brand_suppliers() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update products p set supplier_id = sb.supplier_id from supplier_brands sb
  where p.brand = sb.brand and p.supplier_id is null;
  get diagnostics n = row_count; return n;
end $$;
revoke execute on function public.apply_brand_suppliers() from public, anon, authenticated;

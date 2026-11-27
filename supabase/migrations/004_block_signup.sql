-- פידבק – חסימת הרשמה ציבורית ברמת מסד הנתונים.
-- משתמש חדש נוצר רק דרך הפונקציה admin-users, שמצרפת קוד הזמנה סודי,
-- או כשאין עדיין אף משתמש (המנהל הראשון).
create table if not exists public.app_secrets (key text primary key, value text not null);
alter table public.app_secrets enable row level security; -- ללא מדיניות: רק מפתח השירות ניגש
insert into public.app_secrets (key, value) values ('invite', encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;

create or replace function public.block_public_signup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from profiles)
     and coalesce(new.raw_user_meta_data->>'invite', '') is distinct from (select value from app_secrets where key = 'invite') then
    raise exception 'הרשמה ציבורית חסומה';
  end if;
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite';
  return new;
end $$;
revoke execute on function public.block_public_signup() from public, anon, authenticated;
drop trigger if exists block_public_signup on auth.users;
create trigger block_public_signup before insert on auth.users
  for each row execute function public.block_public_signup();

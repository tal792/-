-- סגירת יום: רק מנהל רואה; תמונות נמחקות אחרי 3 ימים (ע"י shift-reminders), הרשומה נשארת
alter table public.day_closings add column if not exists photos_deleted_at timestamptz;
alter table public.day_closings drop constraint if exists day_closings_photos_check;
alter table public.day_closings add constraint day_closings_photos_check check (
  (photos_deleted_at is null and cardinality(photos) between 3 and 5) or (photos_deleted_at is not null and cardinality(photos) = 0));
drop policy if exists "closings: read" on public.day_closings;
create policy "closings: read" on public.day_closings for select to authenticated using (public.is_manager());
-- תמונות סגירה נשמרות ב-<uid>/closing/ – העובד שצילם לא יכול לצפות בהן
drop policy if exists "photos: read own or manager" on storage.objects;
create policy "photos: read own or manager" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (public.is_manager()
    or ((storage.foldername(name))[1] = auth.uid()::text and coalesce((storage.foldername(name))[2], '') <> 'closing')));

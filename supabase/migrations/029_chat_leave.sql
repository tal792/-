-- פידבק – יציאה מקבוצת צ'אט רגילה ע"י העובד עצמו
drop policy if exists "chat mem: leave" on public.chat_members;
create policy "chat mem: leave" on public.chat_members for delete to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.chat_channels c where c.id = channel_id and c.kind = 'group'));

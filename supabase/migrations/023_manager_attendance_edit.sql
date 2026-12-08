-- פידבק – מנהל מוציא ממשמרת, עורך שעות כניסה/יציאה ומוסיף משמרת ידנית (בלי בדיקת מיקום). כל שינוי נרשם ביומן.
-- (הוחל כ-024_manager_attendance_edit: מדיניות "attendance: manager insert" + attendance_guard מעודכן:
--  attendance.manual / attendance.closed / attendance.edited)
drop policy if exists "attendance: manager insert" on public.attendance;
create policy "attendance: manager insert" on public.attendance for insert to authenticated with check (public.is_manager());

-- הוחל בייצור 26.12 אחרי אישור המשתמש.
-- תיקון: משלוח חיצוני לא דורש מספר חבילות. הבדיקה הישנה בטריגר חסמה "הוכן במחסן" גם אחרי 043.
create or replace function public.shipments_ready_rule() returns trigger
language plpgsql as $$
begin
  if new.status = 'ready' and old.status <> 'ready' then
    if new.external then new.courier_id := null;
    else
      if new.packages is null then raise exception 'צריך מספר חבילות תקין'; end if;
      if new.courier_id is null then raise exception 'צריך לבחור שליח פעיל'; end if;
    end if;
  end if;
  return new;
end $$;

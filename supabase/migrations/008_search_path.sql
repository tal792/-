-- פידבק – הקשחה: search_path קבוע לפונקציות העזר (לפי בדיקת האבטחה של Supabase)
alter function public.week_of(date) set search_path = public;
alter function public.distance_m(float8, float8, float8, float8) set search_path = public;

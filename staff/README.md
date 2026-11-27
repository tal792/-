# 🐾 פידבק – ממלכת החיות: ניהול עובדים

אפליקציה (PWA) לניהול העובדים והפעילות בחנות. עובדת בטלפון ובמחשב, בעברית מלאה.

**שלב 1 (הנוכחי):** כניסה, הרשאות מנהל ועובד, ניהול עובדים, יומן פעילות והתקנה למסך הבית.

## הקמה חד-פעמית (כ-15 דקות, חינם)

### 1. יצירת פרויקט Supabase
1. נרשמים ב-https://supabase.com ולוחצים **New project**. האזור המומלץ: Frankfurt (eu-central-1).
2. **SQL Editor → New query**, מדביקים את כל התוכן של `supabase/migrations/001_base.sql` ולוחצים **Run**.

### 2. חסימת הרשמה ציבורית
**Authentication → Sign In / Providers**:
- מכבים את **Allow new users to sign up**.
- תחת Email מכבים את **Confirm email**.

### 3. יצירת המנהל (אתה)
**Authentication → Users → Add user → Create new user**: מזינים אימייל וסיסמה ומסמנים **Auto Confirm User**.
המשתמש הראשון במערכת מקבל הרשאת מנהל אוטומטית.

### 4. פריסת הפונקציה ליצירת עובדים
**Edge Functions → Deploy a new function → Via Editor**:
- שם הפונקציה: `admin-users`
- מדביקים את התוכן של `supabase/functions/admin-users/index.ts` ולוחצים **Deploy**.

### 5. חיבור האפליקציה
**Project Settings → API**: מעתיקים את **Project URL** ואת המפתח **anon public** לקובץ `staff/config.js`.
את המפתח `service_role` לא מכניסים לקובץ אף פעם.

### 6. פתיחה
אחרי שהקוד עולה ל-GitHub Pages, האפליקציה זמינה בכתובת `https://tal792.github.io/-/staff/`.
- **מנהל:** נכנס עם האימייל שלו.
- **עובדים:** המנהל יוצר אותם במסך **עובדים**, והם נכנסים עם שם משתמש וסיסמה.

## אבטחה
- כל הטבלאות מוגנות ב-RLS: עובד רואה רק את הנתונים שלו, והמנהל רואה הכול.
- רק מנהל פעיל יכול ליצור עובדים או לערוך אותם, דרך הפונקציה `admin-users`.
- עובד מושבת לא יכול להתחבר.

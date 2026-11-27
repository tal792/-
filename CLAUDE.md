# פידבק – ממלכת החיות: אפליקציית ניהול עובדים

## שיטת עבודה
- עונים למשתמש בעברית, קצר וחסכוני בטוקנים. לא מפתחים פיצ'ר שלא אושר; בשינוי עיצובי מציגים סקיצה קודם.
- ענף פיתוח: `claude/pet-store-employee-management-1x4iu2`. פרסום לאוויר = push גם ל-`claude/delivery-route-by-address-lmt0pi` (ענף ברירת המחדל, ממנו GitHub Pages מפרסם).
- לפני כל פרסום: `./staff/bump-version.sh` (האפליקציות המותקנות מתעדכנות לבד לפי `staff/version.txt`).

## מבנה
- `staff/` – PWA בלי בנייה: `index.html`, `js/app.js` (כל המסכים), `style.css`, `sw.js` (מטמון + פוש), `config.js`.
  כתובת: https://tal792.github.io/-/staff/
- `supabase/migrations/` – תיעוד ה-SQL (כבר הוחל על הפרויקט). `supabase/functions/` – Edge Functions:
  `admin-users` (יצירת/עריכת עובדים), `shift-reminders` (תזכורות משמרת כל 5 דק' + מצב `notify` להתראות מיידיות + `test_user`), `sync-products` (קטלוג מאתר WooCommerce).
  כולן עם Verify JWT כבוי – האימות בקוד (JWT של מנהל או כותרת `x-cron-secret`).
- Supabase project id: `bwayjtxstzsslzsiptzv` (פרנקפורט, חינמי). סודות בטבלה `app_secrets` (invite, vapid_public/private, cron).

## מה קיים
עובדים והרשאות (מנהל/עובד, RLS, הרשמה ציבורית חסומה במסד), משימות (חד-פעמיות/חוזרות, תמונת הוכחה),
דיווחים מהחנות, נוכחות לפי מיקום סניף (כפר תבור, כפר חיטים), לוח בקרה בזמן אמת, הודעות,
סידור עבודה (אילוצים, שיבוץ אוטומטי, התנגשויות, החלפות, שעות), דוחות + ייצוא לאקסל,
התראות פוש, קטלוג מוצרים עם גדלים (810 מהאתר), הזמנות מספקים, רשימות סחורה מהמחסן לסניפים.

## משתמשים
מנהל: `tal`. עובד: `yarden`. שם משתמש נשמר כאימייל `<username>@staff.feedback-pets.app`.

## פתוח
- 93 מוצרי טיוטה מהאתר לא יובאו לקטלוג.
- שאלה פתוחה: האם יש עובדי מחסן נפרדים (תפקיד "מחסן").

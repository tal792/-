# TAL GYM AI – שלב A

אפליקציית חדר כושר פרטי בעברית (PWA): הזמנת חברים, ציוד עם תמונות, ספריית תרגילים באישור, תוכניות ידניות, אימון חי שעובד גם בלי רשת, התקדמות וניהול.
עומדת בפני עצמה: אין לה קשר לקוד, למסד הנתונים או לפרסום של אפליקציית העובדים שבאותו ריפו.

**טכנולוגיה:** Vite, React 19, TypeScript, Supabase (Postgres, Auth, Storage). בחרנו באתר סטטי ולא ב-Next.js: כל לוגיקת השרת וההרשאות נמצאת במסד, האתר רץ בכל אחסון סטטי וגם בלי רשת.

## הרצה מקומית
דרישות: Node 22 ומעלה, Docker.
```bash
cd gym && npm ci
npm run db:start                       # Supabase מקומי + כל המיגרציות
npx supabase status                    # כתובת ומפתח publishable
cp .env.example .env.local             # להדביק את שניהם
npm run dev
```
כניסה ראשונה כבעלים, ב-SQL: `select private.new_setup_code();` ואז לפתוח `<כתובת האפליקציה>#join-<הקוד>`.

## משתני סביבה
| שם | מה |
|---|---|
| `VITE_SUPABASE_URL` | כתובת הפרויקט |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | מפתח ציבורי בלבד. לעולם לא secret / service_role |

## גרסה אישית ודמו
`npm run build:preview` יוצר ב-`dist-preview` גרסה בלי Supabase: חדר אישי שנשמר בחשבון Claude (או בדפדפן, אם אין חשבון), וחדר דמו עם 3 משתמשים סינתטיים. הנתונים האלה לא נכללים ב-`npm run build` ולא נזרעים במסד.
`room-pack/` (תמונות החדר האמיתי) נמצא רק במחשב המקומי ולא נשמר ב-Git.

## בדיקות
| פקודה | מה נבדק |
|---|---|
| `npm run typecheck`, `npm run lint` | טיפוסים וכללי קוד |
| `npm test` | לוגיקת אימון, סטטיסטיקה, מילוי מהיר |
| `npm run test:db` | הרשאות ו-RPC מול Supabase מקומי |
| `npm run test:e2e` | מסעות משתמש בדפדפן, 320 עד 1440 פיקסלים |

## מסמכים
[ארכיטקטורה והרשאות](docs/architecture.md) · [אישור תוכן, בטיחות ופרטיות](docs/content-safety-privacy.md) · [פריסה וגיבוי](docs/deploy.md) · [מצב ומגבלות](docs/status.md)

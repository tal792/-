import type { EqCategory, EqStatus, Goal, Level, Measurement, Muscle, Role, Unit } from './types'
export const GOALS: Record<Goal, [string, string]> = {
  strength: ['כוח', 'להרים יותר, לאט ובטוח'], muscle: ['מסת שריר', 'נפח אימון שגדל בהדרגה'], fitness: ['כושר כללי', 'שילוב של כוח ותנועה'],
  endurance: ['סיבולת', 'להחזיק מעמד לאורך זמן'], mobility: ['תנועתיות', 'טווח תנועה ושליטה'], consistency: ['התמדה', 'שגרה שמתאימה לשבוע שלך'], health: ['בריאות כללית', 'להרגיש טוב ולהישאר בתנועה'],
}
export const LEVELS: Record<Level, string> = { new: 'מתחיל/ה', some: 'יש ניסיון', experienced: 'מנוסה' }
export const MUSCLES: Record<Muscle, string> = { chest: 'חזה', back: 'גב', shoulders: 'כתפיים', biceps: 'יד קדמית', triceps: 'יד אחורית', core: 'ליבה', glutes: 'ישבן', quads: 'ירך קדמית', hamstrings: 'ירך אחורית', calves: 'שוקיים', cardio: 'לב־ריאה' }
export const CATS: Record<EqCategory, string> = { multi: 'מכשיר רב־תחנתי', rack: 'מתקן מוט / כלוב', dumbbells: 'משקולות יד', kettlebell: 'קטלבל', bench: 'ספסל', cardio: 'אירובי', mat: 'מזרן', balance: 'שיווי משקל', bar: 'מוט ומשקולות', other: 'אחר' }
export const EQ_STATUS: Record<EqStatus, string> = { draft: 'ממתין לאישור', available: 'זמין', maintenance: 'לא זמין כרגע', archived: 'הוצא מהחדר' }
export const ROLES: Record<Role, string> = { owner: 'בעל/ת החדר', manager: 'מנהל/ת · מאמן/ת', member: 'מתאמן/ת' }
export const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
export const DAYS1 = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש']
export const UNITS: Record<Unit, string> = { kg: 'ק״ג', lb: 'ליברות' }
export const MEASURES: Record<Measurement['type'], string> = { weight: 'משקל', waist: 'היקף מותן', chest: 'היקף חזה', arm: 'היקף זרוע', thigh: 'היקף ירך' }
export const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export const dur = (s: number) => (s >= 120 && s % 60 === 0 ? `${s / 60} דק׳` : `${s} שנ׳`)
export const dateHe = (iso: string, o: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(iso.length === 10 ? iso + 'T12:00' : iso).toLocaleDateString('he-IL', o)

const ERR: Record<string, string> = {
  invite_invalid: 'ההזמנה לא תקפה: פג תוקפה, היא בוטלה או כבר נוצלה. צריך לבקש קישור חדש.', signup_requires_invitation: 'אפשר להצטרף רק עם הזמנה תקפה מבעל החדר.',
  host_slow: 'השמירה לא הצליחה. צריך לבדוק את הרשת ולנסות שוב.',
  host_lost: 'החיבור לחשבון נותק. צריך לסגור ולפתוח את האפליקציה.',
  host_full: 'המקום בחשבון מלא. אפשר למחוק תמונות ישנות ולנסות שוב.',
  host_media: 'אי אפשר להעלות תמונות בתצוגה הזאת.',
  // כך שירות ההתחברות מחזיר דחייה של ההזמנה במסד
  'Database error saving new user': 'ההזמנה לא תקפה או שכבר נוצלה. אפשר להצטרף רק עם הזמנה חדשה מבעל החדר.',
  already_member: 'כבר יש לך חשבון בחדר הזה.', exercise_not_approved: 'אחד התרגילים כבר לא מאושר. צריך להחליף אותו.', equipment_unavailable: 'אחד המכשירים לא זמין כרגע. צריך לבחור ציוד אחר.',
  equipment_required: 'צריך לבחור ציוד לכל תרגיל.', incomplete: 'כדי לאשר צריך שלבי ביצוע, שריר עיקרי ושם של מי שבדק.', not_pending: 'זה כבר טופל.', owner_cannot_delete: 'בעל החדר לא יכול למחוק את החשבון כל עוד החדר פעיל.',
  forbidden: 'אין לך הרשאה לפעולה הזאת.', bad_media: 'התמונה לא התקבלה. נסו להעלות שוב.', not_trainer: 'אפשר לתת גישה רק למנהל או מאמן פעיל.', bad_input: 'חסרים פרטים או שיש ערך לא תקין.',
  'Invalid login credentials': 'המייל או הסיסמה לא נכונים.', 'Email not confirmed': 'צריך לאשר קודם את המייל. שלחנו אליך קישור.', 'User already registered': 'כבר יש חשבון עם המייל הזה. אפשר להתחבר.',
}
export function errText(e: unknown): string {
  const m = String((e as { message?: string })?.message ?? e)
  for (const k in ERR) if (m.includes(k)) return ERR[k]
  if (/fetch|network|load failed/i.test(m)) return 'אין חיבור לאינטרנט. נסו שוב כשתחזור הרשת.'
  if (/password/i.test(m)) return 'הסיסמה חלשה מדי. צריך לפחות 8 תווים.'
  if (/rate limit/i.test(m)) return 'יותר מדי ניסיונות. חכו כמה דקות ונסו שוב.'
  return 'הפעולה לא הצליחה. נסו שוב.'
}

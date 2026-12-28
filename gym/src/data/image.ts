// קידוד מחדש בדפדפן: מאמת שזו תמונה אמיתית, מקטין, ומסיר EXIF ומיקום.
export class ImageError extends Error {}
export interface Edit { rotate: 0 | 90 | 180 | 270; crop: 'full' | 'square' | 'wide'; focus: number }

export async function decode(file: Blob): Promise<ImageBitmap> {
  if (file.size > 25e6) throw new ImageError('הקובץ גדול מ־25MB. צריך תמונה קטנה יותר.')
  if (file.type && !/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) throw new ImageError('אפשר להעלות תמונות בלבד: JPG, PNG או WebP.')
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { throw new ImageError('לא הצלחנו לפתוח את התמונה. נסו קובץ JPG או PNG אחר.') }
}
export function draw(img: ImageBitmap, e: Edit, max: number): HTMLCanvasElement {
  const turned = e.rotate % 180 !== 0
  const W = turned ? img.height : img.width, H = turned ? img.width : img.height
  const ratio = e.crop === 'square' ? 1 : e.crop === 'wide' ? 16 / 10 : W / H
  const cw = Math.min(W, H * ratio), ch = cw / ratio
  const x = (W - cw) * (W / H > ratio ? e.focus : 0.5), y = (H - ch) * (W / H > ratio ? 0.5 : e.focus)
  const k = Math.min(1, max / Math.max(cw, ch))
  const c = document.createElement('canvas'); c.width = Math.round(cw * k); c.height = Math.round(ch * k)
  const g = c.getContext('2d')!
  g.scale(k, k); g.translate(-x, -y); g.translate(W / 2, H / 2); g.rotate((e.rotate * Math.PI) / 180); g.drawImage(img, -img.width / 2, -img.height / 2)
  return c
}
const blob = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new ImageError('שמירת התמונה נכשלה.'))), 'image/jpeg', q))
export const encode = async (img: ImageBitmap, e: Edit) => ({ full: await blob(draw(img, e, 1600), 0.84), thumb: await blob(draw(img, e, 360), 0.8) })

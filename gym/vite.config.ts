import react from '@vitejs/plugin-react'
import { cpSync, existsSync, readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

/** service worker עם רשימת הקבצים של הבנייה. שומר רק את קבצי האפליקציה, אף פעם לא תשובות מהשרת. */
const sw = (): Plugin => ({ name: 'sw', apply: 'build', generateBundle(_, b) {
  const files = ['./', './manifest.webmanifest', './icon.svg', './icon-192.png', ...Object.keys(b).filter(f => !f.endsWith('.map') && f !== 'index.html').map(f => './' + f)]
  const v = [...files.join()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)
  this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync('sw.template.js', 'utf8').replace('__V__', v).replace('__FILES__', JSON.stringify(files)) })
} })
/** תמונות החדר (לא בריפו) מצורפות רק לתצוגה המקדימה הפרטית */
const room = (): Plugin => ({ name: 'room', apply: 'build', closeBundle() { if (existsSync('room-pack')) cpSync('room-pack', 'dist-preview/room', { recursive: true }) } })

export default defineConfig(({ mode }) => ({ base: './', plugins: [react(), ...(mode === 'preview' ? [room()] : [sw()])],
  build: { outDir: mode === 'preview' ? 'dist-preview' : 'dist', target: 'es2022', chunkSizeWarningLimit: 900 } }))

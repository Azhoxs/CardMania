// Migre les images base64 stockées dans la table `cards` vers Supabase Storage.
// Usage :
//   node scripts/migrate-images.mjs            -> simulation (ne modifie rien, affiche les tailles)
//   node scripts/migrate-images.mjs --apply    -> migre pour de bon (sauvegarde locale d'abord)
import { readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
)
const BASE = env.NEXT_PUBLIC_SUPABASE_URL
const KEY = env.SUPABASE_SERVICE_ROLE_KEY
const BUCKET = 'card-images'
const apply = process.argv.includes('--apply')
const H = { apikey: KEY, Authorization: `Bearer ${KEY}` }

const api = async (path, init = {}) => {
  const res = await fetch(`${BASE}${path}`, { ...init, headers: { ...H, ...(init.headers ?? {}) } })
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} -> ${res.status} ${await res.text()}`)
  return res
}

const ids = await (await api('/rest/v1/cards?select=id', { headers: { Range: '0-9999' } })).json()
console.log(`${ids.length} cartes`)

let totalBytes = 0
const backup = []
const todo = []
for (const { id } of ids) {
  const [card] = await (await api(`/rest/v1/cards?id=eq.${id}&select=id,user_id,name,main_image_url,images`)).json()
  const bytes = (card.main_image_url?.length ?? 0) + (card.images ?? []).reduce((n, s) => n + s.length, 0)
  const hasData = card.main_image_url?.startsWith('data:') || (card.images ?? []).some((s) => s.startsWith('data:'))
  totalBytes += bytes
  console.log(`- ${card.name}: ${(bytes / 1024).toFixed(0)} Ko${hasData ? ' (base64)' : ''}`)
  if (hasData) todo.push(card)
}
console.log(`Total en base : ${(totalBytes / 1024 / 1024).toFixed(2)} Mo — ${todo.length} cartes à migrer`)

if (!apply) {
  console.log('Simulation uniquement. Relance avec --apply pour migrer.')
  process.exit(0)
}

writeFileSync(new URL(`../backup-images-${Date.now()}.json`, import.meta.url), JSON.stringify(todo))
console.log('Sauvegarde locale écrite.')

await fetch(`${BASE}/storage/v1/bucket`, {
  method: 'POST',
  headers: { ...H, 'Content-Type': 'application/json' },
  body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true }),
}) // déjà existant = erreur ignorée

const upload = async (userId, dataUrl) => {
  const [header, b64] = dataUrl.split(',')
  const type = /data:([^;]+)/.exec(header)?.[1] ?? 'image/jpeg'
  const path = `${userId}/${randomUUID()}.jpg`
  await api(`/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': type, 'cache-control': 'max-age=31536000' },
    body: Buffer.from(b64, 'base64'),
  })
  return `${BASE}/storage/v1/object/public/${BUCKET}/${path}`
}

for (const card of todo) {
  const cache = new Map()
  const host = async (v) => {
    if (!v?.startsWith('data:')) return v
    if (!cache.has(v)) cache.set(v, await upload(card.user_id, v))
    return cache.get(v)
  }
  const main_image_url = await host(card.main_image_url)
  const images = card.images ? await Promise.all(card.images.map(host)) : card.images
  await api(`/rest/v1/cards?id=eq.${card.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ main_image_url, images }),
  })
  console.log(`OK ${card.name}`)
}
console.log('Migration terminée.')

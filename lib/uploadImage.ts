import { supabase } from '@/lib/supabase'

export const CARD_IMAGES_BUCKET = 'card-images'

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',')
  const mime = /data:([^;]+)/.exec(header)?.[1] ?? 'image/jpeg'
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

/**
 * Envoie une image base64 dans Supabase Storage et renvoie son URL publique.
 * Une valeur qui n'est pas du base64 (URL déjà hébergée) est renvoyée telle quelle.
 */
export async function uploadDataUrl(dataUrl: string, userId: string): Promise<string> {
  if (!dataUrl.startsWith('data:')) return dataUrl

  const blob = dataUrlToBlob(dataUrl)
  const path = `${userId}/${crypto.randomUUID()}.jpg`

  const { error } = await supabase.storage.from(CARD_IMAGES_BUCKET).upload(path, blob, {
    contentType: blob.type,
    cacheControl: '31536000',
    upsert: false,
  })
  if (error) throw error

  return supabase.storage.from(CARD_IMAGES_BUCKET).getPublicUrl(path).data.publicUrl
}

/** Convertit main_image_url + images en URLs hébergées (chaque base64 n'est envoyé qu'une fois). */
export async function hostCardImages<T extends { main_image_url?: string | null; images?: string[] | null }>(
  cardData: T,
  userId: string
): Promise<T> {
  const cache = new Map<string, Promise<string>>()
  const host = (value: string) => {
    if (!cache.has(value)) cache.set(value, uploadDataUrl(value, userId))
    return cache.get(value)!
  }

  const main = cardData.main_image_url ? await host(cardData.main_image_url) : cardData.main_image_url
  const images = cardData.images ? await Promise.all(cardData.images.map(host)) : cardData.images

  return { ...cardData, main_image_url: main, images }
}

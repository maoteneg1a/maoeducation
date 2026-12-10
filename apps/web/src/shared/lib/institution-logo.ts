export function institutionLogoSource(logoUrl?: string | null) {
  if (!logoUrl) return undefined
  if (/^data:image\/(?:png|jpe?g|svg\+xml|webp);base64,/i.test(logoUrl) || /^https?:\/\//i.test(logoUrl)) return logoUrl
  if (!logoUrl.startsWith('/uploads/')) return undefined
  return `${(import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')}${logoUrl}`
}

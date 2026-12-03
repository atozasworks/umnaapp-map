/**
 * Forgiving region lookup for the Place Extractor.
 *
 * A plain "village, taluk, district, state, country" search fails often for
 * small Indian villages, for two reasons:
 *   - the taluk is spelled differently in OpenStreetMap ("Puttur" / "Putturu",
 *     "Sullia" / "Sulya"), so the whole query matches nothing
 *   - the village itself is spelled differently ("Nellyadi" / "Nelyadi",
 *     "Savanoor" / "Savanur")
 *
 * So the lookup tries, in order:
 *   1. the full text
 *   2. the same without the taluk, then with only state + country
 *   3. a typo-tolerant search (Photon) for the village name alone, accepted only
 *      when the name really matches and the place lies inside the district/state typed
 *
 * Nothing found → { found:false, suggestions:[…] } with similar village names nearby.
 */
import axios from 'axios'
import { lookupRegion } from './openPlaceQuery.js'
import { nameSimilarity } from '../utils/openPlaceMatch.js'

const PHOTON_URL = (process.env.PHOTON_URL || 'https://photon.komoot.io').trim().replace(/\/+$/, '')
const PHOTON_ENABLED = String(process.env.PHOTON_ENABLED ?? 'true').toLowerCase() !== 'false'
const USER_AGENT =
  process.env.OSM_USER_AGENT || 'UMNAAPP-Map-Platform/1.0 (https://umnaapp.in; support@umnaapp.in)'

/** A fuzzy hit is used directly at or above this name similarity; below it, it is only suggested. */
const ACCEPT_SIMILARITY = 0.85
const SUGGEST_SIMILARITY = 0.55
/** Settlement kinds Photon reports in osm_value. */
const SETTLEMENTS = new Set(['village', 'hamlet', 'town', 'city', 'suburb', 'neighbourhood', 'locality', 'quarter', 'isolated_dwelling'])

const clean = (v) => String(v || '').trim()
const join = (...parts) => parts.map(clean).filter(Boolean).join(', ')

const inside = (bbox, lat, lng, pad = 0.05) =>
  lat >= bbox.minLat - pad && lat <= bbox.maxLat + pad && lng >= bbox.minLng - pad && lng <= bbox.maxLng + pad

async function photonSearch(name, near) {
  if (!PHOTON_ENABLED) return []
  try {
    const { data } = await axios.get(`${PHOTON_URL}/api`, {
      params: { q: name, limit: 15, lang: 'en', ...(near ? { lat: near.lat, lon: near.lng, zoom: 9, location_bias_scale: 0.5 } : {}) },
      headers: { 'User-Agent': USER_AGENT },
      timeout: 10000,
    })
    return Array.isArray(data?.features) ? data.features : []
  } catch (err) {
    console.warn('[open-places] fuzzy region lookup failed:', err.message)
    return []
  }
}

/**
 * @param {{village?:string, taluk?:string, district?:string, state?:string, country?:string}} parts
 * @returns {Promise<{found:true, name:string, center:{lat:number,lng:number}, bbox:object, matchedBy:string}
 *                  | {found:false, suggestions:string[]}>}
 */
export async function lookupRegionParts(parts) {
  const village = clean(parts.village)
  const taluk = clean(parts.taluk)
  const district = clean(parts.district)
  const state = clean(parts.state)
  const country = clean(parts.country)

  // 1–2. Text search, dropping the parts most often spelled differently.
  const attempts = [join(village, taluk, district, state, country)]
  if (village) {
    if (taluk) attempts.push(join(village, district, state, country))
    if (district || taluk) attempts.push(join(village, state, country))
  }
  const tried = new Set()
  for (const q of attempts) {
    if (!q || tried.has(q.toLowerCase())) continue
    tried.add(q.toLowerCase())
    const hit = await lookupRegion(q)
    if (hit) return { found: true, ...hit, matchedBy: tried.size === 1 ? 'exact' : 'without-taluk' }
  }
  if (!village) return { found: false, suggestions: [] }

  // 3. Typo-tolerant search for the village, limited to the area the user typed.
  const parentQuery = district ? join(district, state, country) : state ? join(state, country) : ''
  const parent = parentQuery ? await lookupRegion(parentQuery) : null
  // A district or state was typed but cannot be located: a bare name match could be anywhere, so do not guess.
  if (parentQuery && !parent) return { found: false, suggestions: [] }

  const features = await photonSearch(village, parent?.center || null)
  const candidates = []
  for (const f of features) {
    const p = f.properties || {}
    const [lng, lat] = f.geometry?.coordinates || []
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !p.name) continue
    if (parent && !inside(parent.bbox, lat, lng)) continue
    if (!parent && country && p.country && clean(p.country).toLowerCase() !== country.toLowerCase()) continue
    const settlement = p.osm_key === 'place' && SETTLEMENTS.has(p.osm_value)
    candidates.push({
      similarity: nameSimilarity(village, p.name),
      settlement,
      lat,
      lng,
      label: join(p.name, p.county || p.district, p.state),
      extent: Array.isArray(p.extent) && p.extent.length === 4 ? p.extent : null,
    })
  }
  // Best name first; among equals prefer a real settlement over a bus stop or temple with the same name.
  candidates.sort((a, b) => b.similarity - a.similarity || Number(b.settlement) - Number(a.settlement))

  const best = candidates[0]
  if (best && best.similarity >= ACCEPT_SIMILARITY) {
    // Photon extent is [west, north, east, south].
    const bbox = best.extent
      ? { minLng: best.extent[0], maxLat: best.extent[1], maxLng: best.extent[2], minLat: best.extent[3] }
      : { minLat: best.lat - 0.0005, maxLat: best.lat + 0.0005, minLng: best.lng - 0.0005, maxLng: best.lng + 0.0005 }
    return {
      found: true,
      name: join(best.label, country),
      center: { lat: best.lat, lng: best.lng },
      bbox,
      matchedBy: 'similar-spelling',
    }
  }

  const suggestions = []
  for (const c of candidates) {
    if (c.settlement && c.similarity >= SUGGEST_SIMILARITY && !suggestions.includes(c.label)) suggestions.push(c.label)
    if (suggestions.length === 3) break
  }
  return { found: false, suggestions }
}

/**
 * Google Maps–style category icons for place markers: a small coloured circle
 * with a white glyph, colour-coded by kind of place (food = orange, health =
 * red, shopping = blue, …). Glyphs are 24×24 SVG paths (Material Icons style).
 */

const GLYPHS = {
  restaurant:
    'M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z',
  hospital:
    'M19 3H5c-1.1 0-1.99.9-1.99 2L3 19c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-1 11h-4v4h-4v-4H6v-4h4V6h4v4h4v4z',
  hotel:
    'M7 13c1.66 0 3-1.34 3-3S8.66 7 7 7s-3 1.34-3 3 1.34 3 3 3zm12-6h-8v7H3V5H1v15h2v-3h18v3h2v-9c0-2.21-1.79-4-4-4z',
  parking:
    'M13 3H6v18h4v-6h3c3.31 0 6-2.69 6-6s-2.69-6-6-6zm.2 8H10V7h3.2c1.1 0 2 .9 2 2s-.9 2-2 2z',
  shop:
    'M19 6h-2c0-2.76-2.24-5-5-5S7 3.24 7 6H5c-1.1 0-1.99.9-1.99 2L3 20c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-7-3c1.66 0 3 1.34 3 3H9c0-1.66 1.34-3 3-3zm0 10c-2.76 0-5-2.24-5-5h2c0 1.66 1.34 3 3 3s3-1.34 3-3h2c0 2.76-2.24 5-5 5z',
  grocery:
    'M7 18c-1.1 0-1.99.9-1.99 2S5.9 22 7 22s2-.9 2-2-.9-2-2-2zM1 2v2h2l3.6 7.59-1.35 2.45c-.16.28-.25.61-.25.96 0 1.1.9 2 2 2h12v-2H7.42c-.14 0-.25-.11-.25-.25l.03-.12.9-1.63h7.45c.75 0 1.41-.41 1.75-1.03l3.58-6.49A1.003 1.003 0 0020 4H5.21l-.94-2H1zm16 16c-1.1 0-1.99.9-1.99 2s.89 2 1.99 2 2-.9 2-2-.9-2-2-2z',
  school: 'M5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82zM12 3L1 9l11 6 9-4.91V17h2V9L12 3z',
  temple:
    'M12 1.5l-1.2 2.5h2.4L12 1.5zM8.6 5l-1.1 3h9l-1.1-3H8.6zM6 9v2h12V9H6zm-1 3l-2 4h18l-2-4H5zm-2 5v5h7v-4h4v4h7v-5H3z',
  bank: 'M4 10v7h3v-7H4zm6 0v7h3v-7h-3zM2 22h19v-3H2v3zm14-12v7h3v-7h-3zm-4.5-9L2 6v2h19V6l-9.5-5z',
  post: 'M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z',
  bus: 'M4 16c0 .88.39 1.67 1 2.22V20c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h8v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4s-8 .5-8 4v10zm3.5 1c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm9 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm1.5-6H6V6h12v5z',
  police: 'M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 6.5l1.2 2.6 2.8.3-2.1 1.9.6 2.8L12 12.7l-2.5 1.4.6-2.8L8 10.4l2.8-.3L12 7.5z',
  fuel: 'M19.77 7.23l.01-.01-3.72-3.72L15 4.56l2.11 2.11c-.94.36-1.61 1.26-1.61 2.33 0 1.38 1.12 2.5 2.5 2.5.36 0 .69-.08 1-.21v7.21c0 .55-.45 1-1 1s-1-.45-1-1V14c0-1.1-.9-2-2-2h-1V5c0-1.1-.9-2-2-2H6c-1.1 0-2 .9-2 2v16h10v-7.5h1.5v5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V9c0-.69-.28-1.32-.73-1.77zM12 10H6V5h6v5zm6 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1z',
  tourist:
    'M9 2L7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-1.8a3.2 3.2 0 100-6.4 3.2 3.2 0 000 6.4z',
  transit:
    'M12 2c-4 0-8 .5-8 4v9.5C4 17.43 5.57 19 7.5 19L6 20.5v.5h2.23l2-2H14l2 2h2v-.5L16.5 19c1.93 0 3.5-1.57 3.5-3.5V6c0-3.5-3.58-4-8-4zM7.5 17c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm3.5-7H6V6h5v4zm2 0V6h5v4h-5zm3.5 7c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z',
  museum: 'M12 2L2 7v2h20V7L12 2zM4 10h2.5v8H4v-8zm4.5 0H11v8H8.5v-8zm4.5 0h2.5v8H13v-8zm4.5 0H20v8h-2.5v-8zM2 19.5h20V22H2v-2.5z',
  pharmacy:
    'M21 5h-2.64l1.14-3.14L17.15 1l-1.46 4H3v2l2 6-2 6v2h18v-2l-2-6 2-6V5zm-5 9h-3v3h-2v-3H8v-2h3V9h2v3h3v2z',
  atm: 'M20 4H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V6c0-1.11-.89-2-2-2zm0 14H4v-6h16v6zm0-10H4V6h16v2z',
  cinema:
    'M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z',
  gym: 'M20.57 14.86L22 13.43 20.57 12 17 15.57 8.43 7 12 3.43 10.57 2 9.14 3.43 7.71 2 5.57 4.14 4.14 2.71 2.71 4.14l1.43 1.43L2 7.71l1.43 1.43L2 10.57 3.43 12 7 8.43 15.57 17 12 20.57 13.43 22l1.43-1.43L16.29 22l2.14-2.14 1.43 1.43 1.43-1.43-1.43-1.43L22 16.29z',
  salon:
    'M9.64 7.64c.23-.5.36-1.05.36-1.64 0-2.21-1.79-4-4-4S2 3.79 2 6s1.79 4 4 4c.59 0 1.14-.13 1.64-.36L10 12l-2.36 2.36C7.14 14.13 6.59 14 6 14c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4c0-.59-.13-1.14-.36-1.64L12 14l7 7h3v-1L9.64 7.64zM6 8c-1.1 0-2-.89-2-2s.9-2 2-2 2 .89 2 2-.9 2-2 2zm0 12c-1.1 0-2-.89-2-2s.9-2 2-2 2 .89 2 2-.9 2-2 2zM19 3l-6 6 2 2 7-7V3z',
  festival: 'M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6z',
  other: 'M12 7a5 5 0 100 10 5 5 0 000-10z',
}

/** Google-like palette: one colour per family of places. */
const COLORS = {
  food: '#F57C00',
  health: '#E53935',
  lodging: '#D9467A',
  shopping: '#4A7FE8',
  transit: '#1A8FA6',
  education: '#7A5BD8',
  religious: '#B8732E',
  finance: '#3E8E5E',
  civic: '#5C6F82',
  attraction: '#0E9F8E',
  car: '#5468C9',
  services: '#A34FD1',
  festival: '#D93025',
  other: '#78838F',
}

const CATEGORY_ICONS = {
  restaurant: { glyph: 'restaurant', color: COLORS.food },
  hospital: { glyph: 'hospital', color: COLORS.health },
  pharmacy: { glyph: 'pharmacy', color: COLORS.health },
  hotel: { glyph: 'hotel', color: COLORS.lodging },
  shop: { glyph: 'shop', color: COLORS.shopping },
  'grocery store': { glyph: 'grocery', color: COLORS.shopping },
  school: { glyph: 'school', color: COLORS.education },
  temple: { glyph: 'temple', color: COLORS.religious },
  bank: { glyph: 'bank', color: COLORS.finance },
  atm: { glyph: 'atm', color: COLORS.finance },
  'post office': { glyph: 'post', color: COLORS.civic },
  'police station': { glyph: 'police', color: COLORS.civic },
  'bus stop': { glyph: 'bus', color: COLORS.transit },
  transit: { glyph: 'transit', color: COLORS.transit },
  parking: { glyph: 'parking', color: COLORS.car },
  'petrol pump': { glyph: 'fuel', color: COLORS.car },
  'tourist place': { glyph: 'tourist', color: COLORS.attraction },
  museum: { glyph: 'museum', color: COLORS.attraction },
  cinema: { glyph: 'cinema', color: COLORS.attraction },
  gym: { glyph: 'gym', color: COLORS.services },
  salon: { glyph: 'salon', color: COLORS.services },
  festival: { glyph: 'festival', color: COLORS.festival },
}

/** Free-text / imported categories that are not one of the app's own names. */
const KEYWORD_ICONS = [
  [/restaurant|cafe|café|food|hotel restaurant|bakery|dhaba|canteen|tiffin|eatery/, 'restaurant'],
  [/hospital|clinic|health|medical|doctor/, 'hospital'],
  [/pharma|chemist|medic/, 'pharmacy'],
  [/lodg|resort|guest ?house|hostel|homestay/, 'hotel'],
  [/grocery|supermarket|kirana|provision/, 'grocery store'],
  [/shop|store|mart|market|mall/, 'shop'],
  [/school|college|university|education|academy/, 'school'],
  [/temple|church|mosque|masjid|gurudwara|shrine|worship|math/, 'temple'],
  [/atm/, 'atm'],
  [/bank|finance/, 'bank'],
  [/post/, 'post office'],
  [/police/, 'police station'],
  [/\bbus\b|bus ?stand|bus ?stop/, 'bus stop'],
  [/station|railway|metro|transit|train/, 'transit'],
  [/parking/, 'parking'],
  [/petrol|fuel|gas station|diesel/, 'petrol pump'],
  [/museum|gallery/, 'museum'],
  [/cinema|theat|movie/, 'cinema'],
  [/tourist|attraction|park|beach|waterfall|viewpoint|fort|monument/, 'tourist place'],
  [/gym|fitness|sport/, 'gym'],
  [/salon|beauty|spa|barber|parlou?r/, 'salon'],
  [/festival|jatre|utsav/, 'festival'],
]

/** @returns {{ glyph: string, color: string, path: string }} */
export function getPlaceCategoryIcon(category) {
  const key = String(category || '').trim().toLowerCase()
  let def = CATEGORY_ICONS[key]
  if (!def && key && key !== 'other') {
    const hit = KEYWORD_ICONS.find(([re]) => re.test(key))
    if (hit) def = CATEGORY_ICONS[hit[1]]
  }
  if (!def) def = { glyph: 'other', color: COLORS.other }
  return { ...def, path: GLYPHS[def.glyph] }
}

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Diameter of the round marker icon (keep in sync with .place-poi-icon in index.css). */
export const PLACE_POI_ICON_PX = 20

/**
 * The round icon drawn at a place's exact coordinate. It doubles as the
 * marker's layout anchor (`user-place-marker-anchor`): labels are placed
 * around it and the collision layout treats it as the place's dot.
 */
export function createPlaceCategoryIconElement(category) {
  const { color, path, glyph } = getPlaceCategoryIcon(category)
  const el = document.createElement('div')
  el.className = 'user-place-marker-anchor place-poi-icon'
  el.dataset.icon = glyph
  el.setAttribute('aria-hidden', 'true')
  el.style.backgroundColor = color

  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('focusable', 'false')
  const p = document.createElementNS(SVG_NS, 'path')
  p.setAttribute('d', path)
  p.setAttribute('fill', '#fff')
  svg.appendChild(p)
  el.appendChild(svg)
  return el
}

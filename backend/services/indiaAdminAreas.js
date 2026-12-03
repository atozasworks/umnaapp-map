/**
 * India's states → districts → taluks, for the Place Extractor dropdowns.
 * Read once from data/india-admin-areas.json (built by scripts/build-india-admin-areas.js
 * from OpenStreetMap boundaries). A missing or broken file gives an empty list, and
 * the extractor falls back to typing the names.
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const DATA_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/india-admin-areas.json')

let cached = null
let cachedMtime = 0

export function getIndiaAdminAreas() {
  try {
    const mtime = fs.statSync(DATA_FILE).mtimeMs
    if (!cached || mtime !== cachedMtime) {
      cached = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))
      cachedMtime = mtime
    }
    return cached
  } catch {
    return { country: 'India', states: [], attribution: null }
  }
}

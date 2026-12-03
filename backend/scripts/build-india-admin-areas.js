/**
 * Builds backend/data/india-admin-areas.json: every Indian state / union territory
 * with its districts and their taluks (sub-districts), for the Place Extractor's
 * State → District → Taluk dropdowns.
 *
 * Source: OpenStreetMap administrative boundaries (admin_level 4 / 5 / 6) through
 * the public Overpass API. Data © OpenStreetMap contributors, ODbL.
 * The names are the ones OpenStreetMap uses, so they also match the region lookup.
 *
 * Run from backend/ (takes a while — one request per state, public servers are slow):
 *
 *   node scripts/build-india-admin-areas.js
 *   node scripts/build-india-admin-areas.js --only "Karnataka,Kerala"   # refresh some states
 *
 * Finished states are kept in a work folder, so a run that stops half way continues
 * where it left off. Pass --fresh to start over.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT_FILE = path.join(__dirname, '../data/india-admin-areas.json')
const WORK_DIR = path.join(os.tmpdir(), 'india-admin-areas-build')

const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]
const USER_AGENT = 'UMNAAPP-Map-Platform/1.0 (admin areas build script)'
const PAUSE_MS = 8000

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : null
}

async function overpass(query, label) {
  let lastError = null
  for (let attempt = 0; attempt < 6; attempt++) {
    const server = SERVERS[attempt < 3 ? 0 : attempt % SERVERS.length]
    try {
      const res = await fetch(server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(240000),
      })
      const text = await res.text()
      if (!res.ok || !text.trimStart().startsWith('{')) throw new Error(`HTTP ${res.status} ${text.slice(0, 60).replace(/\s+/g, ' ')}`)
      const data = JSON.parse(text)
      if (data.remark && /runtime error|timed out/i.test(data.remark)) throw new Error(data.remark.slice(0, 100))
      return data.elements || []
    } catch (err) {
      lastError = err
      console.warn(`  ! ${label}: ${new URL(server).host} failed (${err.message}); retrying…`)
      await sleep(20000 + attempt * 10000)
    }
  }
  throw new Error(`${label}: all servers failed (${lastError?.message})`)
}

const SUFFIX = /\s+(district|taluk|taluku|taluka|taluq|tehsil|tahsil|mandal|mandalam|subdivision|sub-division|sub division|block|circle|subdistrict|sub-district|c\.d\. block|cd block)$/i

/** "Putturu taluk" → "Putturu", "Mysuru District" → "Mysuru". */
function stripSuffix(value) {
  let name = String(value || '').trim()
  for (let i = 0; i < 2; i++) name = name.replace(SUFFIX, '').trim()
  return name
}

function cleanName(tags) {
  let name = String(tags?.['name:en'] || tags?.name || '').trim()
  // Skip names that are not in Latin letters when no English name is tagged.
  if (!/[a-z]/i.test(name)) return null
  return stripSuffix(name) || null
}

const byName = (a, b) => a.name.localeCompare(b.name, 'en')

async function listStates() {
  const elements = await overpass(
    `[out:json][timeout:120];
     area["ISO3166-1"="IN"][admin_level=2]->.in;
     rel(area.in)[boundary=administrative][admin_level=4];
     out tags;`,
    'states'
  )
  const states = elements
    .map((e) => ({ id: e.id, name: cleanName(e.tags), iso: e.tags?.['ISO3166-2'] || null }))
    // admin_level 4 inside the India area also catches bits of neighbours along the border.
    .filter((s) => s.name && (!s.iso || s.iso.startsWith('IN-')))
  const seen = new Set()
  return states.filter((s) => (seen.has(s.name) ? false : seen.add(s.name))).sort(byName)
}

/**
 * Even-odd ray casting over every boundary segment of a relation. The member ways
 * do not have to be joined into rings first: a point is inside when a ray from it
 * crosses the boundary an odd number of times.
 */
function contains(relation, lat, lng) {
  let crossings = 0
  for (const member of relation.members || []) {
    const g = member.type === 'way' ? member.geometry : null
    if (!g) continue
    for (let k = 1; k < g.length; k++) {
      const a = g[k - 1]
      const b = g[k]
      if (!a || !b) continue
      if (a.lat > lat !== b.lat > lat) {
        const x = a.lon + ((lat - a.lat) / (b.lat - a.lat)) * (b.lon - a.lon)
        if (x > lng) crossings++
      }
    }
  }
  return crossings % 2 === 1
}

/**
 * One request per state: district boundaries with their geometry, and every taluk
 * with its centre point. Each taluk is then placed in the district that contains
 * its centre. (Asking the server for "taluks inside district X" once per district
 * is far slower on the public servers.)
 */
async function loadState(state) {
  const elements = await overpass(
    `[out:json][timeout:200];
     rel(${state.id});
     map_to_area->.st;
     rel(area.st)[boundary=administrative][admin_level=5];
     out geom;
     rel(area.st)[boundary=administrative][admin_level=6];
     out center tags;`,
    state.name
  )
  const districts = []
  for (const e of elements) {
    if (String(e.tags?.admin_level) !== '5') continue
    const name = cleanName(e.tags)
    if (name && !districts.some((d) => d.name === name)) districts.push({ name, taluks: [], relation: e })
  }
  for (const e of elements) {
    if (String(e.tags?.admin_level) !== '6' || !e.center) continue
    const name = cleanName(e.tags)
    if (!name) continue
    const district = districts.find((d) => contains(d.relation, e.center.lat, e.center.lon))
    if (district && !district.taluks.includes(name)) district.taluks.push(name)
  }
  return districts
    .map((d) => ({ name: d.name, taluks: d.taluks.sort((a, b) => a.localeCompare(b, 'en')) }))
    .sort(byName)
}

/** Write the data file from the states finished so far (missing ones get no districts). */
function writeOutput(states) {
  const out = {
    generatedAt: new Date().toISOString().slice(0, 10),
    source: 'OpenStreetMap administrative boundaries (admin_level 4/5/6) via Overpass API',
    attribution: '© OpenStreetMap contributors, ODbL — https://www.openstreetmap.org/copyright',
    country: 'India',
    states: states.map((state) => {
      const file = path.join(WORK_DIR, `${state.name.replace(/[^a-z0-9]+/gi, '_')}.json`)
      const districts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []
      // Names are cleaned again here so states saved by an earlier run get the current rules.
      return {
        name: state.name,
        districts: districts.map((d) => ({
          name: stripSuffix(d.name),
          taluks: [...new Set(d.taluks.map(stripSuffix).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en')),
        })),
      }
    }),
  }
  fs.writeFileSync(OUT_FILE, JSON.stringify(out))
  return out
}

async function main() {
  if (flag('fresh')) fs.rmSync(WORK_DIR, { recursive: true, force: true })
  fs.mkdirSync(WORK_DIR, { recursive: true })
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true })

  const statesFile = path.join(WORK_DIR, '_states.json')
  let states
  if (fs.existsSync(statesFile)) states = JSON.parse(fs.readFileSync(statesFile, 'utf8'))
  else {
    console.log('Listing states…')
    states = await listStates()
    fs.writeFileSync(statesFile, JSON.stringify(states))
  }
  console.log(`${states.length} states / union territories.`)

  const only = option('only')?.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) || null
  const failed = []
  for (const state of states) {
    const file = path.join(WORK_DIR, `${state.name.replace(/[^a-z0-9]+/gi, '_')}.json`)
    const refresh = only?.includes(state.name.toLowerCase())
    if (fs.existsSync(file) && !refresh) continue
    if (only && !refresh) continue
    try {
      const started = Date.now()
      const districts = await loadState(state)
      fs.writeFileSync(file, JSON.stringify(districts))
      writeOutput(states) // keep the data file current, so a stopped run still leaves a usable list
      const taluks = districts.reduce((n, d) => n + d.taluks.length, 0)
      console.log(`✓ ${state.name}: ${districts.length} districts, ${taluks} taluks (${Math.round((Date.now() - started) / 1000)}s)`)
    } catch (err) {
      failed.push(state.name)
      console.warn(`✗ ${state.name}: ${err.message}`)
    }
    await sleep(PAUSE_MS)
  }

  const out = writeOutput(states)
  const d = out.states.reduce((n, s) => n + s.districts.length, 0)
  const t = out.states.reduce((n, s) => n + s.districts.reduce((m, x) => m + x.taluks.length, 0), 0)
  const empty = out.states.filter((s) => s.districts.length === 0).map((s) => s.name)
  console.log(`\nWrote ${OUT_FILE}`)
  console.log(`  ${out.states.length} states, ${d} districts, ${t} taluks`)
  if (empty.length) console.log(`  States without districts yet: ${empty.join(', ')} — run again to retry.`)
  if (failed.length) process.exitCode = 1
}

main().catch((err) => {
  console.error('Build failed:', err.message)
  process.exitCode = 1
})

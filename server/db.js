import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { countySeed, pollutantSeed } from './seed-data.js'

const databasePath = resolve(dirname(fileURLToPath(import.meta.url)), '../data/air-quality.sqlite')
mkdirSync(dirname(databasePath), { recursive: true })

export const db = new DatabaseSync(databasePath)
db.exec('PRAGMA foreign_keys = ON')
db.exec(`
  CREATE TABLE IF NOT EXISTS counties (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL UNIQUE,
    capital TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS stations (
    id INTEGER PRIMARY KEY,
    county_id INTEGER NOT NULL REFERENCES counties(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    location TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (county_id, name)
  );
  CREATE TABLE IF NOT EXISTS measurements (
    id INTEGER PRIMARY KEY,
    station_id INTEGER NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
    pollutant TEXT NOT NULL CHECK (pollutant IN ('PM2.5', 'PM10', 'NO₂', 'O₃')),
    value REAL NOT NULL CHECK (value >= 0 AND value <= 1000),
    unit TEXT NOT NULL DEFAULT 'µg/m³',
    measured_at TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'demo'
  );
  CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_stations_county_id ON stations(county_id);
  CREATE INDEX IF NOT EXISTS idx_measurements_station_pollutant_time
    ON measurements(station_id, pollutant, measured_at DESC);
`)

function seedDatabase() {
  const insertCounty = db.prepare('INSERT OR IGNORE INTO counties (code, name, capital) VALUES (?, ?, ?)')
  for (const [code, name, capital] of countySeed) insertCounty.run(code, name, capital)

  const seedMarker = db.prepare("SELECT value FROM app_meta WHERE key = 'initial_seed_complete'").get()
  if (seedMarker) return

  const insertStation = db.prepare(`
    INSERT OR IGNORE INTO stations (county_id, name, location)
    SELECT id, ?, ? FROM counties WHERE code = ?
  `)
  for (const [code, name, capital] of countySeed) {
    insertStation.run(`Stație demo ${capital}`, capital, code)
  }

  if (db.prepare('SELECT COUNT(*) AS count FROM measurements').get().count > 0) {
    db.prepare("INSERT INTO app_meta (key, value) VALUES ('initial_seed_complete', ?)").run(new Date().toISOString())
    return
  }

  const stations = db.prepare('SELECT s.id, c.code, c.name, c.capital, c.id AS county_id FROM stations s JOIN counties c ON c.id = s.county_id ORDER BY c.code').all()
  const insertMeasurement = db.prepare(`
    INSERT INTO measurements (station_id, pollutant, value, unit, measured_at, source)
    VALUES (?, ?, ?, ?, ?, 'demo')
  `)
  const now = Date.now()
  db.exec('BEGIN')
  try {
    stations.forEach((station, countyIndex) => {
      const base = countySeed.find(([code]) => code === station.code)[3]
      pollutantSeed.forEach((pollutant, pollutantIndex) => {
        const pollutantBase = pollutant.offset + base * pollutant.factor
        for (let hourAgo = 167; hourAgo >= 0; hourAgo -= 1) {
          const wave = 1 + Math.sin((hourAgo / 4) + countyIndex * 0.37 + pollutantIndex) * 0.13
          const value = Math.max(0, Math.round(pollutantBase * wave * 10) / 10)
          const measuredAt = new Date(now - hourAgo * 60 * 60 * 1000).toISOString()
          insertMeasurement.run(station.id, pollutant.code, value, pollutant.unit, measuredAt)
        }
      })
    })
    db.prepare("INSERT INTO app_meta (key, value) VALUES ('initial_seed_complete', ?)").run(new Date().toISOString())
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

seedDatabase()

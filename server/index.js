import express from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { db } from './db.js'
import { pollutantSeed } from './seed-data.js'

const app = express()
const port = Number(process.env.PORT) || 3001
const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const distPath = resolve(projectRoot, 'dist')
const pollutants = new Set(pollutantSeed.map(({ code }) => code))
app.use(express.json({ limit: '20kb' }))
app.use((request, response, next) => {
  if (['POST', 'PUT', 'PATCH'].includes(request.method)
    && (request.body === null || typeof request.body !== 'object' || Array.isArray(request.body))) {
    return apiError(response, 400, 'Corpul cererii trebuie să fie un obiect JSON.')
  }
  return next()
})

function apiError(response, status, message) {
  return response.status(status).json({ error: message })
}

function parseId(value) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

function requiredText(value, label, minLength, maxLength) {
  if (typeof value !== 'string') return `${label} este obligatoriu.`
  const text = value.trim()
  if (text.length < minLength || text.length > maxLength) {
    return `${label} trebuie să aibă între ${minLength} și ${maxLength} caractere.`
  }
  return null
}

function parseMeasurementFields(body, current = null) {
  const stationId = body.stationId === undefined && current ? current.station_id : parseId(body.stationId)
  const pollutant = body.pollutant === undefined && current ? current.pollutant : body.pollutant
  const value = body.value === undefined && current ? current.value : body.value
  const measuredAtInput = body.measuredAt === undefined && current ? current.measured_at : body.measuredAt

  if (!stationId || !db.prepare('SELECT id FROM stations WHERE id = ?').get(stationId)) {
    return { error: 'Alegeți o stație existentă.' }
  }
  if (!pollutants.has(pollutant)) return { error: 'Poluantul selectat nu este acceptat.' }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1000) {
    return { error: 'Valoarea trebuie să fie un număr între 0 și 1000.' }
  }
  if (typeof measuredAtInput !== 'string' || !Number.isFinite(Date.parse(measuredAtInput))) {
    return { error: 'Data măsurătorii nu este validă.' }
  }

  const unit = pollutantSeed.find((item) => item.code === pollutant).unit
  return { stationId, pollutant, value, unit, measuredAt: new Date(measuredAtInput).toISOString() }
}

function stationFields(body, current = null) {
  const countyCode = body.countyCode === undefined && current ? current.county_code : body.countyCode
  const name = body.name === undefined && current ? current.name : body.name
  const location = body.location === undefined && current ? current.location : body.location
  const nameError = requiredText(name, 'Denumirea stației', 2, 80)
  if (nameError) return { error: nameError }
  const locationError = requiredText(location, 'Localizarea', 2, 120)
  if (locationError) return { error: locationError }
  const county = typeof countyCode === 'string'
    ? db.prepare('SELECT id, code FROM counties WHERE code = ?').get(countyCode.trim().toUpperCase())
    : null
  if (!county) return { error: 'Selectați un județ existent.' }
  return { countyId: county.id, countyCode: county.code, name: name.trim(), location: location.trim() }
}

app.get('/api/health', (_request, response) => response.json({ status: 'ok' }))

app.get('/api/counties', (request, response) => {
  const pollutant = request.query.pollutant ?? 'PM2.5'
  if (!pollutants.has(pollutant)) return apiError(response, 400, 'Poluantul selectat nu este acceptat.')
  const counties = db.prepare(`
    SELECT c.id, c.code, c.name, c.capital,
      m.id AS measurementId, m.value, m.unit, m.measured_at AS measuredAt,
      s.id AS stationId, s.name AS stationName, s.location AS stationLocation
    FROM counties c
    LEFT JOIN measurements m ON m.id = (
      SELECT mx.id
      FROM measurements mx
      JOIN stations sx ON sx.id = mx.station_id
      WHERE sx.county_id = c.id AND mx.pollutant = ?
      ORDER BY mx.measured_at DESC, mx.id DESC LIMIT 1
    )
    LEFT JOIN stations s ON s.id = m.station_id
    ORDER BY c.name
  `).all(pollutant)
  response.json(counties)
})

app.get('/api/stations', (request, response) => {
  const countyCode = request.query.countyCode
  const query = `
    SELECT s.id, s.name, s.location, s.created_at AS createdAt,
      c.code AS countyCode, c.name AS countyName,
      COUNT(m.id) AS measurementCount
    FROM stations s
    JOIN counties c ON c.id = s.county_id
    LEFT JOIN measurements m ON m.station_id = s.id
    ${countyCode ? 'WHERE c.code = ?' : ''}
    GROUP BY s.id
    ORDER BY c.name, s.name
  `
  response.json(countyCode ? db.prepare(query).all(String(countyCode).toUpperCase()) : db.prepare(query).all())
})

app.get('/api/stations/:id', (request, response) => {
  const id = parseId(request.params.id)
  if (!id) return apiError(response, 400, 'Identificatorul stației nu este valid.')
  const station = db.prepare(`
    SELECT s.id, s.name, s.location, s.created_at AS createdAt,
      c.code AS countyCode, c.name AS countyName
    FROM stations s JOIN counties c ON c.id = s.county_id WHERE s.id = ?
  `).get(id)
  return station ? response.json(station) : apiError(response, 404, 'Stația nu a fost găsită.')
})

app.post('/api/stations', (request, response) => {
  const fields = stationFields(request.body)
  if (fields.error) return apiError(response, 400, fields.error)
  const result = db.prepare('INSERT INTO stations (county_id, name, location) VALUES (?, ?, ?)').run(fields.countyId, fields.name, fields.location)
  const created = db.prepare(`
    SELECT s.id, s.name, s.location, c.code AS countyCode, c.name AS countyName
    FROM stations s JOIN counties c ON c.id = s.county_id WHERE s.id = ?
  `).get(Number(result.lastInsertRowid))
  return response.status(201).json(created)
})

function updateStation(request, response, partial = false) {
  const id = parseId(request.params.id)
  if (!id) return apiError(response, 400, 'Identificatorul stației nu este valid.')
  const current = db.prepare(`
    SELECT s.id, s.name, s.location, c.code AS county_code
    FROM stations s JOIN counties c ON c.id = s.county_id WHERE s.id = ?
  `).get(id)
  if (!current) return apiError(response, 404, 'Stația nu a fost găsită.')
  const fields = stationFields(request.body, partial ? current : null)
  if (fields.error) return apiError(response, 400, fields.error)
  db.prepare('UPDATE stations SET county_id = ?, name = ?, location = ? WHERE id = ?').run(fields.countyId, fields.name, fields.location, id)
  const updated = db.prepare(`
    SELECT s.id, s.name, s.location, c.code AS countyCode, c.name AS countyName
    FROM stations s JOIN counties c ON c.id = s.county_id WHERE s.id = ?
  `).get(id)
  return response.json(updated)
}

app.put('/api/stations/:id', (request, response) => updateStation(request, response))
app.patch('/api/stations/:id', (request, response) => updateStation(request, response, true))

app.delete('/api/stations/:id', (request, response) => {
  const id = parseId(request.params.id)
  if (!id) return apiError(response, 400, 'Identificatorul stației nu este valid.')
  const result = db.prepare('DELETE FROM stations WHERE id = ?').run(id)
  return result.changes ? response.json({ deleted: true }) : apiError(response, 404, 'Stația nu a fost găsită.')
})

app.get('/api/measurements', (request, response) => {
  const { countyCode, pollutant } = request.query
  if (pollutant && !pollutants.has(pollutant)) return apiError(response, 400, 'Poluantul selectat nu este acceptat.')
  const parsedLimit = Number(request.query.limit ?? 50)
  const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 200) : 50
  const filters = []
  const params = []
  if (countyCode) {
    filters.push('c.code = ?')
    params.push(String(countyCode).toUpperCase())
  }
  if (pollutant) {
    filters.push('m.pollutant = ?')
    params.push(pollutant)
  }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : ''
  const rows = db.prepare(`
    SELECT m.id, m.station_id AS stationId, st.name AS stationName,
      c.code AS countyCode, c.name AS countyName,
      m.pollutant, m.value, m.unit, m.measured_at AS measuredAt, m.source
    FROM measurements m
    JOIN stations st ON st.id = m.station_id
    JOIN counties c ON c.id = st.county_id
    ${where}
    ORDER BY m.measured_at DESC, m.id DESC
    LIMIT ?
  `).all(...params, limit)
  response.json(rows)
})

app.get('/api/measurements/:id', (request, response) => {
  const id = parseId(request.params.id)
  if (!id) return apiError(response, 400, 'Identificatorul măsurătorii nu este valid.')
  const measurement = db.prepare(`
    SELECT m.id, m.station_id AS stationId, st.name AS stationName,
      c.code AS countyCode, c.name AS countyName,
      m.pollutant, m.value, m.unit, m.measured_at AS measuredAt, m.source
    FROM measurements m
    JOIN stations st ON st.id = m.station_id
    JOIN counties c ON c.id = st.county_id
    WHERE m.id = ?
  `).get(id)
  return measurement ? response.json(measurement) : apiError(response, 404, 'Măsurătoarea nu a fost găsită.')
})

app.post('/api/measurements', (request, response) => {
  const fields = parseMeasurementFields(request.body)
  if (fields.error) return apiError(response, 400, fields.error)
  const result = db.prepare(`
    INSERT INTO measurements (station_id, pollutant, value, unit, measured_at, source)
    VALUES (?, ?, ?, ?, ?, 'manual')
  `).run(fields.stationId, fields.pollutant, fields.value, fields.unit, fields.measuredAt)
  const created = db.prepare(`
    SELECT m.id, m.station_id AS stationId, s.name AS stationName,
      c.code AS countyCode, c.name AS countyName,
      m.pollutant, m.value, m.unit, m.measured_at AS measuredAt, m.source
    FROM measurements m
    JOIN stations s ON s.id = m.station_id
    JOIN counties c ON c.id = s.county_id WHERE m.id = ?
  `).get(Number(result.lastInsertRowid))
  return response.status(201).json(created)
})

function updateMeasurement(request, response, partial = false) {
  const id = parseId(request.params.id)
  if (!id) return apiError(response, 400, 'Identificatorul măsurătorii nu este valid.')
  const current = db.prepare('SELECT * FROM measurements WHERE id = ?').get(id)
  if (!current) return apiError(response, 404, 'Măsurătoarea nu a fost găsită.')
  const fields = parseMeasurementFields(request.body, partial ? current : null)
  if (fields.error) return apiError(response, 400, fields.error)
  db.prepare(`
    UPDATE measurements SET station_id = ?, pollutant = ?, value = ?, unit = ?, measured_at = ?, source = 'manual'
    WHERE id = ?
  `).run(fields.stationId, fields.pollutant, fields.value, fields.unit, fields.measuredAt, id)
  const updated = db.prepare(`
    SELECT m.id, m.station_id AS stationId, s.name AS stationName,
      c.code AS countyCode, c.name AS countyName,
      m.pollutant, m.value, m.unit, m.measured_at AS measuredAt, m.source
    FROM measurements m
    JOIN stations s ON s.id = m.station_id
    JOIN counties c ON c.id = s.county_id WHERE m.id = ?
  `).get(id)
  return response.json(updated)
}

app.put('/api/measurements/:id', (request, response) => updateMeasurement(request, response))
app.patch('/api/measurements/:id', (request, response) => updateMeasurement(request, response, true))

app.delete('/api/measurements/:id', (request, response) => {
  const id = parseId(request.params.id)
  if (!id) return apiError(response, 400, 'Identificatorul măsurătorii nu este valid.')
  const result = db.prepare('DELETE FROM measurements WHERE id = ?').run(id)
  return result.changes ? response.json({ deleted: true }) : apiError(response, 404, 'Măsurătoarea nu a fost găsită.')
})

app.get('/api/trends', (request, response) => {
  const { countyCode, pollutant = 'PM2.5', range = '24h' } = request.query
  if (typeof countyCode !== 'string' || !db.prepare('SELECT id FROM counties WHERE code = ?').get(countyCode.toUpperCase())) {
    return apiError(response, 400, 'Alegeți un județ existent.')
  }
  if (!pollutants.has(pollutant)) return apiError(response, 400, 'Poluantul selectat nu este acceptat.')
  if (!['24h', '7d'].includes(range)) return apiError(response, 400, 'Intervalul trebuie să fie 24h sau 7d.')
  const query = range === '24h'
    ? `
      SELECT strftime('%Y-%m-%dT%H:00:00Z', m.measured_at) AS measuredAt, ROUND(AVG(m.value), 1) AS value
      FROM measurements m JOIN stations s ON s.id = m.station_id
      JOIN counties c ON c.id = s.county_id
      WHERE c.code = ? AND m.pollutant = ? AND julianday(m.measured_at) >= julianday('now', '-24 hours')
      GROUP BY measuredAt ORDER BY measuredAt
    `
    : `
      SELECT measuredAt, value FROM (
        SELECT strftime('%Y-%m-%d', m.measured_at) AS measuredAt, ROUND(AVG(m.value), 1) AS value
        FROM measurements m JOIN stations s ON s.id = m.station_id
        JOIN counties c ON c.id = s.county_id
        WHERE c.code = ? AND m.pollutant = ? AND julianday(m.measured_at) >= julianday('now', '-7 days')
        GROUP BY measuredAt ORDER BY measuredAt DESC LIMIT 7
      ) ORDER BY measuredAt
    `
  response.json(db.prepare(query).all(countyCode.toUpperCase(), pollutant))
})

app.use('/api', (_request, response) => apiError(response, 404, 'Ruta API nu a fost găsită.'))

if (existsSync(distPath)) app.use(express.static(distPath))
app.use((error, _request, response, _next) => {
  if (error instanceof SyntaxError && 'body' in error) return apiError(response, 400, 'Corpul JSON al cererii nu este valid.')
  if (String(error.code ?? '').startsWith('ERR_SQLITE_CONSTRAINT')) {
    return apiError(response, 409, 'Operația ar încălca o regulă de integritate a bazei de date.')
  }
  console.error(error)
  return apiError(response, 500, 'A apărut o eroare internă. Încercați din nou.')
})

app.listen(port, () => {
  console.log(`API aer. rulează la http://localhost:${port}`)
})

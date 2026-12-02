import { useEffect, useMemo, useState } from 'react'
import { api } from './api.js'

const pollutants = {
  'PM2.5': { unit: 'µg/m³', description: 'Particule fine' },
  'PM10': { unit: 'µg/m³', description: 'Particule inhalabile' },
  'NO₂': { unit: 'µg/m³', description: 'Dioxid de azot' },
  'O₃': { unit: 'µg/m³', description: 'Ozon' },
}

function qualityFor(value) {
  if (value == null) return { label: 'Fără date', color: 'muted', level: 'No data' }
  if (value <= 20) return { label: 'Foarte bună', color: 'mint', level: 'Clean air' }
  if (value <= 35) return { label: 'Bună', color: 'mint', level: 'Good air' }
  if (value <= 50) return { label: 'Moderată', color: 'gold', level: 'Moderate' }
  return { label: 'Nesănătoasă', color: 'coral', level: 'Elevated' }
}

function Icon({ name, size = 18 }) {
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    map: <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z" /><path d="M9 3v15m6-12v15" /></>,
    chart: <><path d="M3 3v18h18" /><path d="m7 14 4-4 4 4 6-7" /></>,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
    plus: <><path d="M12 5v14m-7-7h14" /></>,
    edit: <><path d="m16 4 4 4L9 19l-5 1 1-5z" /><path d="m14 6 4 4" /></>,
    trash: <><path d="M3 6h18m-2 0-.9 14H5.9L5 6m4 0V4h6v2m-5 4v6m4-6v6" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}

function TrendChart({ trend, range, pollutant, countyName, error }) {
  const values = trend.map((point) => Number(point.value))
  const min = Math.min(...values, 0)
  const max = Math.max(...values, 1)
  const spread = Math.max(max - min, 1)
  const coords = trend.map((point, index) => {
    const x = trend.length === 1 ? 340 : 36 + (index * 608) / (trend.length - 1)
    const y = 112 - ((Number(point.value) - min) / spread) * 80
    return `${x},${y}`
  }).join(' ')
  const area = trend.length ? `36,120 ${coords} 644,120` : ''
  const labels = trend.filter((_point, index) => {
    const interval = Math.max(1, Math.floor(trend.length / 6))
    return index % interval === 0 || index === trend.length - 1
  })

  if (error) return <div className="chart-message error-text">{error}</div>
  if (!trend.length) return <div className="chart-message">Nu există măsurători pentru acest interval.</div>

  return (
    <div className="chart-wrap">
      <svg className="trend-chart" viewBox="0 0 680 152" role="img" aria-label={`Evoluția ${pollutant} pentru ${countyName}`}>
        <defs>
          <linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#5c9b78" stopOpacity=".22" />
            <stop offset="100%" stopColor="#5c9b78" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[30, 60, 90, 120].map((y) => <line key={y} x1="36" x2="644" y1={y} y2={y} className="chart-gridline" />)}
        <polygon points={area} fill="url(#chartFill)" />
        <polyline points={coords} className="chart-line" />
        {trend.length > 1 && <circle cx="644" cy={112 - ((Number(trend[trend.length - 1].value) - min) / spread) * 80} r="4.5" className="chart-dot" />}
      </svg>
      <div className="chart-labels">{labels.map((point) => {
        const date = new Date(point.measuredAt)
        const label = range === '24h'
          ? date.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })
          : date.toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' })
        return <span key={point.measuredAt}>{label}</span>
      })}</div>
    </div>
  )
}

function localDateTime(value = new Date()) {
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function Management({ counties, onChanged }) {
  const [stations, setStations] = useState([])
  const [measurements, setMeasurements] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [editingStation, setEditingStation] = useState(null)
  const [editingMeasurement, setEditingMeasurement] = useState(null)
  const [stationError, setStationError] = useState('')
  const [measurementError, setMeasurementError] = useState('')
  const [savingStation, setSavingStation] = useState(false)
  const [savingMeasurement, setSavingMeasurement] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    Promise.all([api.stations(), api.measurements(40)])
      .then(([stationRows, measurementRows]) => {
        if (!active) return
        setStations(stationRows)
        setMeasurements(measurementRows)
      })
      .catch((error) => {
        if (active) setLoadError(error.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  async function saveStation(event) {
    event.preventDefault()
    setStationError('')
    const form = event.currentTarget
    const data = new FormData(form)
    const body = {
      countyCode: data.get('countyCode'),
      name: String(data.get('name') ?? '').trim(),
      location: String(data.get('location') ?? '').trim(),
    }
    if (body.name.length < 2 || body.name.length > 80 || body.location.length < 2 || body.location.length > 120) {
      setStationError('Verifică denumirea stației (2–80 caractere) și localizarea (2–120 caractere).')
      return
    }

    setSavingStation(true)
    try {
      if (editingStation) await api.updateStation(editingStation.id, body)
      else await api.createStation(body)
      form.reset()
      setEditingStation(null)
      await onChanged()
    } catch (error) {
      setStationError(error.message)
    } finally {
      setSavingStation(false)
    }
  }

  async function deleteStation(station) {
    if (!window.confirm(`Șterge stația „${station.name}” și toate măsurătorile asociate?`)) return
    setStationError('')
    try {
      await api.deleteStation(station.id)
      if (editingStation?.id === station.id) setEditingStation(null)
      await onChanged()
    } catch (error) {
      setStationError(error.message)
    }
  }

  async function saveMeasurement(event) {
    event.preventDefault()
    setMeasurementError('')
    const form = event.currentTarget
    const data = new FormData(form)
    const numericValue = Number(data.get('value'))
    const measuredAtInput = String(data.get('measuredAt') ?? '')
    if (!Number.isFinite(Date.parse(measuredAtInput))) {
      setMeasurementError('Data și ora măsurătorii nu sunt valide.')
      return
    }
    const measuredAt = new Date(measuredAtInput).toISOString()
    if (!Number.isFinite(numericValue) || numericValue < 0 || numericValue > 1000) {
      setMeasurementError('Valoarea trebuie să fie un număr între 0 și 1000.')
      return
    }

    const body = {
      stationId: Number(data.get('stationId')),
      pollutant: data.get('pollutant'),
      value: numericValue,
      measuredAt,
    }
    setSavingMeasurement(true)
    try {
      if (editingMeasurement) await api.updateMeasurement(editingMeasurement.id, body)
      else await api.createMeasurement(body)
      form.reset()
      setEditingMeasurement(null)
      await onChanged()
    } catch (error) {
      setMeasurementError(error.message)
    } finally {
      setSavingMeasurement(false)
    }
  }

  async function deleteMeasurement(measurement) {
    if (!window.confirm('Ștergi această măsurătoare?')) return
    setMeasurementError('')
    try {
      await api.deleteMeasurement(measurement.id)
      if (editingMeasurement?.id === measurement.id) setEditingMeasurement(null)
      await onChanged()
    } catch (error) {
      setMeasurementError(error.message)
    }
  }

  return (
    <section className="management-view">
      <div className="management-heading">
        <div><div className="eyebrow"><span className="eyebrow-line" /> DATE ȘI MONITORIZARE</div><h1>Administrare<span>.</span></h1><p>Gestionează stațiile și măsurătorile salvate în baza de date.</p></div>
        <span className="data-badge"><span /> DATE DEMO + DATE MANUALE</span>
      </div>
      {loadError && <div className="form-alert" role="alert">{loadError}</div>}
      {loading ? <div className="management-loading">Se încarcă înregistrările din baza de date…</div> : (
        <div className="management-grid">
          <article className="management-card">
            <div className="management-card-heading"><div><div className="section-kicker">ENTITATE 1</div><h2>Stații de monitorizare</h2><p>{stations.length} stații înregistrate</p></div><span className="management-icon"><Icon name="pin" /></span></div>
            <form className="data-form" onSubmit={saveStation}>
              <h3>{editingStation ? 'Editează stația' : 'Adaugă o stație'}</h3>
              <label>Județ<select name="countyCode" required defaultValue={editingStation?.countyCode ?? counties[0]?.code ?? ''} key={`county-${editingStation?.id ?? 'new'}`}>{counties.map((county) => <option key={county.code} value={county.code}>{county.name}</option>)}</select></label>
              <label>Denumirea stației<input name="name" required minLength="2" maxLength="80" defaultValue={editingStation?.name ?? ''} placeholder="ex. Stația Centrală" key={`station-name-${editingStation?.id ?? 'new'}`} /></label>
              <label>Localizare<input name="location" required minLength="2" maxLength="120" defaultValue={editingStation?.location ?? ''} placeholder="ex. Piața Unirii, Iași" key={`station-location-${editingStation?.id ?? 'new'}`} /></label>
              {stationError && <p className="form-error" role="alert">{stationError}</p>}
              <div className="form-actions"><button className="primary-button" disabled={savingStation || !counties.length}><Icon name={editingStation ? 'edit' : 'plus'} size={15} />{savingStation ? 'Se salvează…' : editingStation ? 'Salvează modificările' : 'Adaugă stația'}</button>{editingStation && <button type="button" className="quiet-button" onClick={() => { setEditingStation(null); setStationError('') }}>Anulează</button>}</div>
            </form>
            <div className="data-list">
              <div className="data-list-heading"><span>STAȚIE / JUDEȚ</span><span>ACȚIUNI</span></div>
              {stations.map((station) => <div className="data-row" key={station.id}><div><strong>{station.name}</strong><span>{station.countyName} · {station.location}</span></div><div className="row-actions"><button type="button" aria-label={`Editează ${station.name}`} title="Editează" onClick={() => { setEditingStation(station); setStationError('') }}><Icon name="edit" size={15} /></button><button type="button" className="delete-action" aria-label={`Șterge ${station.name}`} title="Șterge stația și măsurătorile" onClick={() => deleteStation(station)}><Icon name="trash" size={15} /></button></div></div>)}
            </div>
          </article>

          <article className="management-card">
            <div className="management-card-heading"><div><div className="section-kicker">ENTITATE 2</div><h2>Măsurători</h2><p>{measurements.length} înregistrări recente afișate</p></div><span className="management-icon"><Icon name="chart" /></span></div>
            <form className="data-form" onSubmit={saveMeasurement}>
              <h3>{editingMeasurement ? 'Editează măsurătoarea' : 'Adaugă o măsurătoare'}</h3>
              <label>Stație<select name="stationId" required defaultValue={editingMeasurement?.stationId ?? stations[0]?.id ?? ''} key={`measurement-station-${editingMeasurement?.id ?? stations[0]?.id ?? 'new'}`}>{stations.map((station) => <option key={station.id} value={station.id}>{station.name} — {station.countyName}</option>)}</select></label>
              <div className="form-field-row"><label>Poluant<select name="pollutant" defaultValue={editingMeasurement?.pollutant ?? 'PM2.5'} key={`measurement-pollutant-${editingMeasurement?.id ?? 'new'}`}>{Object.entries(pollutants).map(([code, pollutant]) => <option key={code} value={code}>{code} — {pollutant.description}</option>)}</select></label><label>Valoare (µg/m³)<input name="value" type="number" required min="0" max="1000" step="0.1" defaultValue={editingMeasurement?.value ?? ''} placeholder="ex. 24.5" key={`measurement-value-${editingMeasurement?.id ?? 'new'}`} /></label></div>
              <label>Data și ora<input name="measuredAt" type="datetime-local" required defaultValue={editingMeasurement ? localDateTime(editingMeasurement.measuredAt) : localDateTime()} key={`measurement-time-${editingMeasurement?.id ?? 'new'}`} /></label>
              {measurementError && <p className="form-error" role="alert">{measurementError}</p>}
              <div className="form-actions"><button className="primary-button" disabled={savingMeasurement || !stations.length}><Icon name={editingMeasurement ? 'edit' : 'plus'} size={15} />{savingMeasurement ? 'Se salvează…' : editingMeasurement ? 'Salvează modificările' : 'Adaugă măsurătoarea'}</button>{editingMeasurement && <button type="button" className="quiet-button" onClick={() => { setEditingMeasurement(null); setMeasurementError('') }}>Anulează</button>}</div>
            </form>
            <div className="data-list">
              <div className="data-list-heading measurement-list-heading"><span>ULTIMELE MĂSURĂTORI</span><span>VALOARE / ACȚIUNI</span></div>
              {measurements.map((measurement) => <div className="data-row measurement-row" key={measurement.id}><div><strong>{measurement.pollutant} · {measurement.countyName}</strong><span>{measurement.stationName} · {new Date(measurement.measuredAt).toLocaleString('ro-RO')}</span></div><div className="measurement-actions"><b>{measurement.value} <small>{measurement.unit}</small></b><div className="row-actions"><button type="button" aria-label={`Editează măsurătoarea ${measurement.id}`} title="Editează" onClick={() => { setEditingMeasurement(measurement); setMeasurementError('') }}><Icon name="edit" size={15} /></button><button type="button" className="delete-action" aria-label={`Șterge măsurătoarea ${measurement.id}`} title="Șterge" onClick={() => deleteMeasurement(measurement)}><Icon name="trash" size={15} /></button></div></div></div>)}
              {!measurements.length && <div className="empty-search">Nu există măsurători.</div>}
            </div>
          </article>
        </div>
      )}
      <p className="management-footnote">Ștergerea unei stații șterge și măsurătorile asociate. API-ul validează din nou fiecare câmp înainte de salvare.</p>
    </section>
  )
}

export default function App() {
  const [activeView, setActiveView] = useState('dashboard')
  const [pollutant, setPollutant] = useState('PM2.5')
  const [counties, setCounties] = useState([])
  const [selectedCode, setSelectedCode] = useState('B')
  const [search, setSearch] = useState('')
  const [range, setRange] = useState('24h')
  const [trend, setTrend] = useState([])
  const [trendError, setTrendError] = useState('')
  const [dashboardError, setDashboardError] = useState('')
  const [dashboardLoading, setDashboardLoading] = useState(true)
  const [managementVersion, setManagementVersion] = useState(0)

  useEffect(() => {
    let active = true
    setDashboardLoading(true)
    setDashboardError('')
    api.counties(pollutant)
      .then((rows) => {
        if (!active) return
        setCounties(rows)
        if (!rows.some((county) => county.code === selectedCode)) setSelectedCode(rows[0]?.code ?? '')
      })
      .catch((error) => {
        if (active) setDashboardError(error.message)
      })
      .finally(() => {
        if (active) setDashboardLoading(false)
      })
    return () => { active = false }
  }, [pollutant, managementVersion])

  const selectedCounty = counties.find((county) => county.code === selectedCode) ?? null
  const selectedValue = selectedCounty?.value == null ? null : Number(selectedCounty.value)
  const quality = qualityFor(selectedValue)
  const filteredCounties = useMemo(() => counties.filter((county) => `${county.name} ${county.capital}`.toLowerCase().includes(search.trim().toLowerCase())), [counties, search])
  const ranked = counties.filter((county) => county.value != null).slice().sort((a, b) => Number(a.value) - Number(b.value))
  const cleanest = ranked[0] ?? null
  const highest = ranked[ranked.length - 1] ?? null
  const nationalAverage = ranked.length ? (ranked.reduce((sum, county) => sum + Number(county.value), 0) / ranked.length).toFixed(1) : '—'

  useEffect(() => {
    if (!selectedCode || activeView !== 'dashboard') return undefined
    let active = true
    setTrendError('')
    api.trends(selectedCode, pollutant, range)
      .then((rows) => { if (active) setTrend(rows) })
      .catch((error) => { if (active) { setTrend([]); setTrendError(error.message) } })
    return () => { active = false }
  }, [selectedCode, pollutant, range, activeView, managementVersion])

  async function refreshAfterMutation() {
    setManagementVersion((version) => version + 1)
    const rows = await api.counties(pollutant)
    setCounties(rows)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" onClick={() => setActiveView('dashboard')} aria-label="Aer — pagina principală">
          <span className="brand-mark"><span /><span /><span /></span>
          <span className="brand-name">aer<span>.</span></span>
        </a>
        <div className="nav-caption">MENIU</div>
        <nav className="main-nav" aria-label="Navigare principală">
          <button type="button" className={`nav-link ${activeView === 'dashboard' ? 'active' : ''}`} onClick={() => setActiveView('dashboard')}><Icon name="grid" /> <span>Prezentare</span></button>
          <button type="button" className="nav-link" onClick={() => { setActiveView('dashboard'); setTimeout(() => document.getElementById('county-map')?.scrollIntoView({ behavior: 'smooth' }), 0) }}><Icon name="map" /> <span>Județe</span><span className="nav-count">42</span></button>
          <button type="button" className={`nav-link ${activeView === 'dashboard' ? '' : 'active'}`} onClick={() => setActiveView('manage')}><Icon name="chart" /> <span>Administrare</span></button>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <div className="note-icon"><Icon name="info" size={16} /></div>
            <div><strong>Despre date</strong><p>Valorile demo și modificările sunt salvate în SQLite.</p></div>
          </div>
          <div className="profile">
            <div className="profile-avatar">RO</div>
            <div><strong>România</strong><span>Proiect demonstrativ</span></div>
            <span className="profile-dots">···</span>
          </div>
        </div>
      </aside>

      <main className="main-content" id="overview">
        <header className="topbar">
          <div className="breadcrumb">România <span>/</span> <strong>{activeView === 'dashboard' ? 'Calitatea aerului' : 'Administrare date'}</strong></div>
          <div className="topbar-right">
            <span className="data-badge"><span /> DATE DEMO</span>
            <span className="updated">Salvate într-o bază SQLite locală</span>
          </div>
        </header>

        {activeView === 'manage' ? (
          <Management counties={counties} onChanged={refreshAfterMutation} key={managementVersion} />
        ) : (
          <>
            <section className="page-intro">
              <div>
                <div className="eyebrow"><span className="eyebrow-line" /> AERUL PE CARE ÎL RESPIRĂM</div>
                <h1>Respiră mai informat<span>.</span></h1>
                <p className="intro-copy">Urmărește calitatea aerului în toate județele României.</p>
              </div>
              <label className="search-box">
                <Icon name="search" size={18} />
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Caută un județ..." aria-label="Caută județ" />
                <kbd>⌘ K</kbd>
              </label>
            </section>

            {dashboardError && <div className="form-alert" role="alert">{dashboardError} Verifică dacă serverul API rulează (`npm run dev:all`).</div>}
            <section className="overview-grid" aria-label="Rezumatul calității aerului">
              <article className={`air-card ${quality.color}`}>
                <div className="air-card-top">
                  <span className="card-overline">CALITATEA AERULUI · {selectedCounty?.name.toLocaleUpperCase('ro-RO') ?? 'SELECTEAZĂ JUDEȚUL'}</span>
                  <span className="today-pill"><span /> DEMO</span>
                </div>
                <div className="air-reading">
                  <div className="aqi-number">{selectedValue == null ? '—' : selectedValue}<span className="aqi-unit">{selectedValue == null ? '' : pollutants[pollutant].unit}</span></div>
                  <div className="aqi-separator" />
                  <div className="aqi-label"><span className="status-dot" /><strong>{dashboardLoading ? 'Se încarcă…' : quality.label}</strong><span>{quality.level}</span></div>
                </div>
                <div className="air-card-footer">
                  <div className="footer-icon"><Icon name="pin" size={15} /></div>
                  <span>Stație asociată</span><strong>{selectedCounty?.stationName ?? '—'}</strong>
                  <span className="footer-right">{pollutants[pollutant].description}</span>
                </div>
                <div className="air-decoration" aria-hidden="true"><i /><i /><i /><i /><i /></div>
              </article>

              <article className="metric-card">
                <div className="metric-card-heading"><span>POLUANT SELECTAT</span><span className="metric-info" title={pollutants[pollutant].description}><Icon name="info" size={15} /></span></div>
                <div className="metric-main"><span className="metric-value">{selectedValue == null ? '—' : selectedValue}</span><span className="metric-unit">{selectedValue == null ? '' : pollutants[pollutant].unit}</span></div>
                <div className="metric-name">{pollutants[pollutant].description} <span>({pollutant})</span></div>
                <div className="metric-divider" />
                <div className="metric-foot"><span>Media pe țară</span><strong>{nationalAverage} <small>{nationalAverage === '—' ? '' : pollutants[pollutant].unit}</small></strong></div>
              </article>

              <article className="metric-card comparison-card">
                <div className="metric-card-heading"><span>COMPARAȚIE NAȚIONALĂ</span><span className="comparison-icon"><Icon name="chart" size={15} /></span></div>
                <div className="compare-row"><span className="compare-bullet clean" /><div><span>Valoarea minimă</span><strong>{cleanest?.name ?? '—'}</strong></div><b>{cleanest?.value ?? '—'}<small> {cleanest ? pollutants[pollutant].unit : ''}</small></b></div>
                <div className="compare-row"><span className="compare-bullet high" /><div><span>Valoarea maximă</span><strong>{highest?.name ?? '—'}</strong></div><b>{highest?.value ?? '—'}<small> {highest ? pollutants[pollutant].unit : ''}</small></b></div>
                <div className="compare-foot"><span className="mini-bars"><i /><i /><i /><i /><i /><i /><i /></span><span>{counties.length} zone din baza de date</span><Icon name="arrow" size={14} /></div>
              </article>
            </section>

            <section className="map-panel" id="county-map">
              <div className="panel-heading">
                <div><div className="section-kicker">EXPLOREAZĂ PE ZONE</div><h2>Județele României</h2><p>Selectează un județ pentru a vedea nivelul măsurat.</p></div>
                <div className="pollutant-switch" role="group" aria-label="Selectează poluantul">
                  {Object.keys(pollutants).map((name) => <button key={name} className={pollutant === name ? 'selected' : ''} onClick={() => setPollutant(name)}>{name}</button>)}
                </div>
              </div>
              <div className="county-toolbar"><div className="county-count"><span className="live-dot" /> {filteredCounties.length === 42 ? '41 județe + București · 42 zone' : `${filteredCounties.length} ${filteredCounties.length === 1 ? 'rezultat' : 'rezultate'}`}</div><div className="legend"><span><i className="legend-good" /> Bună</span><span><i className="legend-mid" /> Moderată</span><span><i className="legend-high" /> Ridicată</span></div></div>
              {dashboardLoading && !counties.length ? <div className="empty-search">Se încarcă măsurătorile din baza de date…</div> : filteredCounties.length ? (
                <div className="county-grid">
                  {filteredCounties.map((county) => {
                    const reading = county.value == null ? null : Number(county.value)
                    const tone = qualityFor(reading).color
                    return (
                      <button key={county.code} className={`county-tile ${tone} ${selectedCode === county.code ? 'chosen' : ''}`} onClick={() => setSelectedCode(county.code)} aria-pressed={selectedCode === county.code}>
                        <span className="county-code">{county.code}</span><span className="county-name">{county.name}</span><span className="county-value">{reading == null ? '—' : reading}<small>{reading == null ? '' : ' µg'}</small></span>
                      </button>
                    )
                  })}
                </div>
              ) : <div className="empty-search">Nu am găsit niciun județ pentru „{search}”. Încearcă altă căutare.</div>}
              <div className="map-footnote">Valori demonstrative persistate local; nu sunt măsurători oficiale în timp real.</div>
            </section>

            <section className="trend-panel" id="trend">
              <div className="trend-heading">
                <div><div className="section-kicker">EVOLUȚIE · DIN BAZA DE DATE</div><h2>Tendința poluării <span>· {selectedCounty?.name ?? '—'}</span></h2></div>
                <div className="range-switch" role="group" aria-label="Intervalul graficului">
                  <button className={range === '24h' ? 'selected' : ''} onClick={() => setRange('24h')}>24 ore</button>
                  <button className={range === '7d' ? 'selected' : ''} onClick={() => setRange('7d')}>7 zile</button>
                </div>
              </div>
              <div className="trend-summary"><span className="trend-number">{selectedValue ?? '—'}<small> {selectedValue == null ? '' : pollutants[pollutant].unit}</small></span><span className="trend-change">Măsurători salvate în SQLite</span></div>
              <TrendChart trend={trend} range={range} pollutant={pollutant} countyName={selectedCounty?.name ?? ''} error={trendError} />
              <div className="trend-note"><span className="note-dot" /> Istoric demonstrativ preluat prin API · {selectedCounty?.capital ?? 'România'}</div>
            </section>

            <footer className="page-footer"><span>aer. · Proiect demonstrativ · Bază de date SQLite</span><span>Datele pot fi administrate din meniul Administrare</span></footer>
          </>
        )}
      </main>
    </div>
  )
}

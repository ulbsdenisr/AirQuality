async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  })
  const result = response.status === 204 ? null : await response.json()
  if (!response.ok) throw new Error(result?.error ?? `Cererea a eșuat (${response.status}).`)
  return result
}

function bodyRequest(method, body) {
  return { method, body: JSON.stringify(body) }
}

export const api = {
  counties: (pollutant) => request(`/api/counties?pollutant=${encodeURIComponent(pollutant)}`),
  stations: () => request('/api/stations'),
  measurements: (limit = 40) => request(`/api/measurements?limit=${limit}`),
  trends: (countyCode, pollutant, range) => request(`/api/trends?countyCode=${encodeURIComponent(countyCode)}&pollutant=${encodeURIComponent(pollutant)}&range=${range}`),
  createStation: (body) => request('/api/stations', bodyRequest('POST', body)),
  updateStation: (id, body) => request(`/api/stations/${id}`, bodyRequest('PUT', body)),
  deleteStation: (id) => request(`/api/stations/${id}`, { method: 'DELETE' }),
  createMeasurement: (body) => request('/api/measurements', bodyRequest('POST', body)),
  updateMeasurement: (id, body) => request(`/api/measurements/${id}`, bodyRequest('PUT', body)),
  deleteMeasurement: (id) => request(`/api/measurements/${id}`, { method: 'DELETE' }),
}

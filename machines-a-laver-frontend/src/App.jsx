import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

const API_BASE = import.meta.env.VITE_API_BASE || '/api'
const DEFAULT_BUILDINGS = [
  { name: 'U4', id: '30dwf80glk9eyyff' },
  { name: 'U6', id: '30dwf80gljgu5fxu' },
  { name: 'U7', id: '30dwf80glk9ezzr9' },
]

const STORAGE_KEY = 'washer_buildings_v1'

const loadBuildings = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_BUILDINGS
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_BUILDINGS
    return parsed
  } catch (error) {
    return DEFAULT_BUILDINGS
  }
}

const saveBuildings = (buildings) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(buildings))
}

const parseNumber = (value) => {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

const parseDate = (value) => {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date
}

const isMachineFree = (machine) => {
  const state = parseNumber(machine.machine_state)
  return state === 0
}

const getRemainingMinutes = (machine) => {
  const keyMap = {
    remaining_minutes: 1,
    minutes_left: 1,
    remaining_time: 1,
    time_remaining: 1,
    time_left: 1,
    remaining_seconds: 1 / 60,
    seconds_left: 1 / 60,
    time_left_seconds: 1 / 60,
  }

  for (const [key, factor] of Object.entries(keyMap)) {
    if (key in machine) {
      const value = parseNumber(machine[key])
      if (value === null) continue
      return Math.max(0, Math.round(value * factor))
    }
  }

  const startedAt = parseDate(machine.started_at)
  const durationKeys = [
    ['cycle_duration', 1],
    ['program_duration', 1],
    ['duration_minutes', 1],
    ['duration_seconds', 1 / 60],
  ]

  if (startedAt) {
    for (const [key, factor] of durationKeys) {
      if (key in machine) {
        const duration = parseNumber(machine[key])
        if (duration === null) continue
        const durationMinutes = duration * factor
        const elapsed = (Date.now() - startedAt.getTime()) / 60000
        return Math.max(0, Math.round(durationMinutes - elapsed))
      }
    }
  }

  return null
}

const summarizeMachines = (machines) => {
  const total = machines.length
  const free = machines.filter((machine) => isMachineFree(machine)).length
  const remaining = machines
    .filter((machine) => !isMachineFree(machine))
    .map(getRemainingMinutes)
    .filter((value) => value !== null)

  return {
    total,
    free,
    minRemaining: remaining.length ? Math.min(...remaining) : null,
  }
}

const fetchMachines = async (buildingId, signal) => {
  const response = await fetch(`${API_BASE}/public/${buildingId}`, {
    signal,
    cache: 'no-store',
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`)
  }
  return response.json()
}

function App() {
  const [buildings, setBuildings] = useState(loadBuildings)
  const [selectedId, setSelectedId] = useState(
    loadBuildings()[0]?.id || DEFAULT_BUILDINGS[0].id,
  )
  const [machines, setMachines] = useState([])
  const [statsById, setStatsById] = useState({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [lastUpdated, setLastUpdated] = useState(null)
  const [autoRefresh, setAutoRefresh] = useState(true)

  const [newName, setNewName] = useState('')
  const [newId, setNewId] = useState('')

  const [watching, setWatching] = useState(null)
  const [watchStatus, setWatchStatus] = useState('')
  const watchRef = useRef({ intervalId: null, previousState: null })

  const selectedBuilding = buildings.find((building) => building.id === selectedId)

  useEffect(() => {
    saveBuildings(buildings)
    if (!buildings.some((building) => building.id === selectedId)) {
      setSelectedId(buildings[0]?.id || '')
    }
  }, [buildings, selectedId])

  const refreshSelected = async () => {
    if (!selectedBuilding) return
    setLoading(true)
    setError('')
    const controller = new AbortController()

    try {
      const data = await fetchMachines(selectedBuilding.id, controller.signal)
      setMachines(data)
      setStatsById((current) => ({
        ...current,
        [selectedBuilding.id]: summarizeMachines(data),
      }))
      setLastUpdated(new Date())
    } catch (err) {
      setError(
        'Failed to reach the API. The backend proxy might be offline or blocked.',
      )
    } finally {
      setLoading(false)
    }
  }

  const refreshAll = async () => {
    if (!buildings.length) return
    setError('')

    try {
      const results = await Promise.all(
        buildings.map(async (building) => {
          const data = await fetchMachines(building.id)
          return { id: building.id, data }
        }),
      )

      const nextStats = { ...statsById }
      results.forEach(({ id, data }) => {
        nextStats[id] = summarizeMachines(data)
        if (id === selectedBuilding?.id) {
          setMachines(data)
        }
      })
      setStatsById(nextStats)
      setLastUpdated(new Date())
    } catch (err) {
      setError('Failed to refresh all buildings. The proxy might be offline.')
    }
  }

  useEffect(() => {
    refreshSelected()
  }, [selectedId])

  useEffect(() => {
    refreshAll()
  }, [buildings])

  useEffect(() => {
    if (!autoRefresh) return undefined
    const intervalId = window.setInterval(() => {
      refreshSelected()
    }, 30000)
    return () => window.clearInterval(intervalId)
  }, [autoRefresh, selectedId])

  useEffect(() => {
    return () => {
      if (watchRef.current.intervalId) {
        window.clearInterval(watchRef.current.intervalId)
      }
    }
  }, [])

  const recommendation = useMemo(() => {
    let best = null
    buildings.forEach((building) => {
      const stats = statsById[building.id]
      if (!stats) return
      const ratio = stats.total ? stats.free / stats.total : 0
      if (!best) {
        best = { building, stats, ratio }
        return
      }
      if (stats.free > best.stats.free) {
        best = { building, stats, ratio }
        return
      }
      if (stats.free === best.stats.free) {
        if (stats.free === 0 && stats.minRemaining !== null) {
          if (
            best.stats.minRemaining === null ||
            stats.minRemaining < best.stats.minRemaining
          ) {
            best = { building, stats, ratio }
            return
          }
        }
        if (ratio > best.ratio) {
          best = { building, stats, ratio }
        }
      }
    })
    return best
  }, [buildings, statsById])

  const startWatch = (machine) => {
    if (!selectedBuilding) return
    if (watchRef.current.intervalId) {
      window.clearInterval(watchRef.current.intervalId)
    }

    watchRef.current.previousState = isMachineFree(machine)
    setWatching({
      buildingId: selectedBuilding.id,
      buildingName: selectedBuilding.name,
      machineName: machine.machine_name,
    })
    setWatchStatus('Watching...')

    watchRef.current.intervalId = window.setInterval(async () => {
      try {
        const data = await fetchMachines(selectedBuilding.id)
        const current = data.find(
          (item) => item.machine_name === machine.machine_name,
        )
        if (!current) return
        const isFree = isMachineFree(current)
        if (watchRef.current.previousState === false && isFree) {
          setWatchStatus('Machine is free now.')
          if (Notification?.permission === 'granted') {
            new Notification('Machine is free', {
              body: `${machine.machine_name} is now free in ${selectedBuilding.name}.`,
            })
          }
          window.clearInterval(watchRef.current.intervalId)
          watchRef.current.intervalId = null
          return
        }
        watchRef.current.previousState = isFree
      } catch (err) {
        setWatchStatus('Watch failed to refresh.')
      }
    }, 20000)
  }

  const stopWatch = () => {
    if (watchRef.current.intervalId) {
      window.clearInterval(watchRef.current.intervalId)
      watchRef.current.intervalId = null
    }
    setWatching(null)
    setWatchStatus('')
  }

  const requestNotifications = async () => {
    if (!('Notification' in window)) return
    if (Notification.permission === 'default') {
      await Notification.requestPermission()
    }
  }

  const addBuilding = () => {
    const name = newName.trim().toUpperCase()
    const id = newId.trim()
    if (!name || !id) return
    if (buildings.some((building) => building.name === name)) return
    if (buildings.some((building) => building.id === id)) return
    setBuildings([...buildings, { name, id }])
    setNewName('')
    setNewId('')
  }

  const removeBuilding = (id) => {
    setBuildings(buildings.filter((building) => building.id !== id))
  }

  const selectedStats = selectedBuilding
    ? statsById[selectedBuilding.id] || summarizeMachines(machines)
    : null

  return (
    <div className="app">
      <header className="hero">
        <div>
          <p className="eyebrow">Laundry status</p>
          <h1>Machines a laver</h1>
          <p className="subtitle">
            Live availability, estimated wait, and a quick recommendation.
          </p>
        </div>
        <div className="hero-actions">
          <button className="primary" type="button" onClick={refreshSelected}>
            Refresh
          </button>
          <button className="ghost" type="button" onClick={refreshAll}>
            Refresh all
          </button>
          <label className="toggle">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(event) => setAutoRefresh(event.target.checked)}
            />
            Auto refresh
          </label>
        </div>
      </header>

      <section className="panel">
        <div className="panel-header">
          <h2>Building</h2>
          <div className="select-row">
            <select
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {buildings.map((building) => (
                <option key={building.id} value={building.id}>
                  {building.name}
                </option>
              ))}
            </select>
            <span className="meta">
              {loading ? 'Loading...' : 'Ready'}
            </span>
          </div>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <div className="stats">
          <div className="stat-card">
            <p className="stat-label">Free now</p>
            <p className="stat-value">
              {selectedStats ? selectedStats.free : 0}/
              {selectedStats ? selectedStats.total : 0}
            </p>
          </div>
          <div className="stat-card">
            <p className="stat-label">Fastest wait</p>
            <p className="stat-value">
              {selectedStats?.minRemaining !== null
                ? `~${selectedStats.minRemaining} min`
                : 'n/a'}
            </p>
          </div>
          <div className="stat-card accent">
            <p className="stat-label">Recommendation</p>
            <p className="stat-value">
              {recommendation
                ? `${recommendation.building.name} (${recommendation.stats.free}/${recommendation.stats.total})`
                : 'n/a'}
            </p>
            {recommendation?.stats.free === 0 &&
              recommendation.stats.minRemaining !== null ? (
              <p className="stat-hint">
                Wait ~{recommendation.stats.minRemaining} min
              </p>
            ) : null}
          </div>
        </div>

        <div className="timestamp">
          Last update:{' '}
          {lastUpdated ? lastUpdated.toLocaleTimeString() : 'n/a'}
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Machines</h2>
          <p className="meta">Tap watch on a busy machine to get alerted.</p>
        </div>
        <div className="machine-grid">
          {machines.map((machine, index) => {
            const isFree = isMachineFree(machine)
            const remaining = isFree ? null : getRemainingMinutes(machine)
            return (
              <article
                key={`${machine.machine_name}-${index}`}
                className={`machine-card ${isFree ? 'free' : 'busy'}`}
              >
                <div>
                  <h3>{machine.machine_name || 'Machine'}</h3>
                  <p className="machine-state">
                    {isFree ? 'Free' : 'Busy'}
                    {remaining !== null ? ` ~${remaining} min` : ''}
                  </p>
                </div>
                <div className="machine-actions">
                  {isFree ? (
                    <span className="pill success">Ready</span>
                  ) : (
                    <button
                      className="ghost"
                      type="button"
                      onClick={() => startWatch(machine)}
                    >
                      Watch
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </section>

      <section className="panel split">
        <div>
          <div className="panel-header">
            <h2>Watch</h2>
            <button className="ghost" type="button" onClick={requestNotifications}>
              Enable notifications
            </button>
          </div>
          <div className="watch-card">
            {watching ? (
              <>
                <p className="watch-title">{watching.machineName}</p>
                <p className="watch-subtitle">
                  {watching.buildingName} • {watchStatus || 'Watching...'}
                </p>
                <button className="ghost" type="button" onClick={stopWatch}>
                  Stop watch
                </button>
              </>
            ) : (
              <p className="meta">Select a busy machine to start watching.</p>
            )}
          </div>
        </div>

        <div>
          <div className="panel-header">
            <h2>Manage buildings</h2>
            <p className="meta">Add U5 by name and ID.</p>
          </div>
          <div className="manage">
            <div className="form-row">
              <input
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="Name (U5)"
              />
              <input
                value={newId}
                onChange={(event) => setNewId(event.target.value)}
                placeholder="Building ID"
              />
              <button className="primary" type="button" onClick={addBuilding}>
                Add
              </button>
            </div>
            <div className="building-list">
              {buildings.map((building) => (
                <div key={building.id} className="building-row">
                  <span>{building.name}</span>
                  <span className="mono">{building.id}</span>
                  <button
                    className="ghost"
                    type="button"
                    onClick={() => removeBuilding(building.id)}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

export default App

import { useEffect, useRef, useState, useMemo } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import {
  ROUTE_CORRIDORS,
  type RouteStop,
  buildCorridorMapsUrl,
} from '../corridors'
import { customerName } from '../selectors'
import { getAreaZoneOfPlan, effDate } from '../rules'
import { todayISO, diffDays, startOfWeek, addDays } from '../dates'
import type { ServicePlan } from '../types'

export interface CorridorMapPeriodFilter {
  type?: 'month' | 'thisWeek' | 'year' | 'all' | 'bucket'
  bucket?: string
  buckets?: string[]
  monthPrefix?: string
  yearPrefix?: string
  weekStart?: string
  weekEnd?: string
  label?: string
}

interface CorridorMapModalProps {
  initialCorridorId?: string
  onClose: () => void
  onSelectPlan?: (plan: ServicePlan) => void
  periodFilter?: CorridorMapPeriodFilter
}

export function CorridorMapModal({
  initialCorridorId = 'jalintim',
  onClose,
  onSelectPlan,
  periodFilter,
}: CorridorMapModalProps) {
  const { db } = useApp()
  const { currentBranch, branchName } = useAuth()
  const today = todayISO()

  // Selected corridor state (defaults to Jalintim Muba Utara)
  const [selectedCorridorId, setSelectedCorridorId] = useState(initialCorridorId)
  const activeCorridor = useMemo(() => {
    return ROUTE_CORRIDORS.find((c) => c.id === selectedCorridorId) || ROUTE_CORRIDORS[0]
  }, [selectedCorridorId])

  // Selected stop for deep drill-down in side panel
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null)

  // Map DOM reference and Leaflet instances
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const mapInstanceRef = useRef<L.Map | null>(null)
  const layerGroupRef = useRef<L.LayerGroup | null>(null)

  // ESC key to close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  // Extract only ACTIVE plans to be worked on (status !== 'done') belonging to this corridor
  const corridorPlans = useMemo(() => {
    return db.servicePlans.filter((p) => {
      // Only jobs that are going to be worked on (exclude finished/done unless 'done' is explicitly in buckets)
      const hasDone = periodFilter?.buckets?.includes('done') || periodFilter?.bucket === 'done'
      if (p.status === 'done' && !hasDone) return false

      if (periodFilter) {
        const d = effDate(db, p, today)
        const buckets = periodFilter.buckets || (periodFilter.bucket ? [periodFilter.bucket] : [])
        if (buckets.length > 0 && !buckets.includes('all')) {
          const ws = startOfWeek(today)
          let match = false
          for (const b of buckets) {
            if (b === 'overdue') {
              if (d < today) match = true
            } else if (b === 'thisWeek') {
              if (d >= today && d < addDays(ws, 7)) match = true
            } else if (b === 'w2') {
              if (d >= addDays(ws, 7) && d < addDays(ws, 14)) match = true
            } else if (b === 'w3') {
              if (d >= addDays(ws, 14) && d < addDays(ws, 21)) match = true
            } else if (b === 'w4') {
              if (d >= addDays(ws, 21) && d < addDays(ws, 28)) match = true
            } else if (b === 'nextmonth') {
              if (d >= addDays(ws, 28)) match = true
            } else if (b === 'done') {
              if (p.status === 'done') match = true
            }
            if (match) break
          }
          if (!match) return false
        } else if (periodFilter.type && periodFilter.type !== 'all' && periodFilter.type !== 'bucket') {
          if (periodFilter.type === 'month' && periodFilter.monthPrefix && !d.startsWith(periodFilter.monthPrefix)) {
            return false
          }
          if (periodFilter.type === 'year' && periodFilter.yearPrefix && !d.startsWith(periodFilter.yearPrefix)) {
            return false
          }
          if (periodFilter.type === 'thisWeek' && periodFilter.weekStart && periodFilter.weekEnd) {
            if (d < periodFilter.weekStart || d >= periodFilter.weekEnd) return false
          }
        }
      }

      const u = db.units.find((x) => x.id === p.unitId)
      const cName = u ? customerName(db, u.customerId) : (p.customerName || '')
      const zone = getAreaZoneOfPlan(db, p)
      const cleanZone = zone.toLowerCase()
      const cleanCust = cName.toLowerCase()

      // Match against corridor zones
      if (activeCorridor.zones.some((z) => cleanZone.includes(z.toLowerCase()))) {
        return true
      }
      // Match against stops customer keywords
      for (const stop of activeCorridor.stops) {
        if (stop.customerMatch?.some((cm) => cleanCust.includes(cm.toLowerCase()))) {
          return true
        }
      }
      return false
    })
  }, [db, activeCorridor, periodFilter, today])

  // Calculate stats and map active stop plans
  const stopStats = useMemo(() => {
    return activeCorridor.stops.map((stop) => {
      const plansAtStop = corridorPlans.filter((p) => {
        const u = db.units.find((x) => x.id === p.unitId)
        const cName = (u ? customerName(db, u.customerId) : (p.customerName || '')).toLowerCase()
        const zone = getAreaZoneOfPlan(db, p).toLowerCase()

        if (stop.customerMatch?.some((cm) => cName.includes(cm.toLowerCase()))) {
          return true
        }
        if (stop.zone && zone.includes(stop.zone.toLowerCase())) {
          return true
        }
        if (stop.name && zone.includes(stop.name.toLowerCase())) {
          return true
        }
        return false
      })

      const overduePlans = plansAtStop.filter(
        (p) => effDate(db, p, today) < today
      )
      const scheduledPlans = plansAtStop.filter(
        (p) => effDate(db, p, today) >= today
      )

      return {
        stop,
        total: plansAtStop.length,
        plans: plansAtStop,
        overdue: overduePlans.length,
        scheduled: scheduledPlans.length,
        active: plansAtStop.length,
      }
    })
  }, [activeCorridor, corridorPlans, db, today])

  // Only stops with active work to be performed OR origin hub
  const activeStops = useMemo(() => {
    return stopStats.filter(
      (s) =>
        s.active > 0 ||
        s.stop.id.includes('plb') ||
        s.stop.name.toLowerCase().includes('hub') ||
        s.stop.name.toLowerCase().includes('cabang') ||
        s.stop.id.includes('bdl') ||
        s.stop.name.toLowerCase().includes('bandar lampung')
    )
  }, [stopStats])

  // Summary counts for current corridor (focused purely on pending/active work)
  const totalCorridorActive = corridorPlans.length
  const totalCorridorOverdue = stopStats.reduce((acc, s) => acc + s.overdue, 0)
  const totalCorridorScheduled = stopStats.reduce((acc, s) => acc + s.scheduled, 0)

  // Focus helper: resets bounds to active stops
  const handleResetFocus = () => {
    if (!mapInstanceRef.current || !activeCorridor) return
    if (activeStops.length > 0) {
      const stopPoints = activeStops.map((s) => [s.stop.lat, s.stop.lng] as [number, number])
      const bounds = L.latLngBounds(stopPoints)
      mapInstanceRef.current.fitBounds(bounds, { padding: [50, 50], maxZoom: 12 })
    }
    setSelectedStopId(null)
  }

  // Pan to specific stop
  const handleFocusStop = (stop: RouteStop) => {
    setSelectedStopId(stop.id)
    if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo([stop.lat, stop.lng], 12, { duration: 0.8 })
    }
  }

  // Initialize and update Leaflet Map
  useEffect(() => {
    if (!mapContainerRef.current) return

    // Mitigate React StrictMode / double init: remove previous instance cleanly
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove()
      mapInstanceRef.current = null
    }

    // 1. Create Leaflet map instance
    const map = L.map(mapContainerRef.current, {
      center: activeCorridor.center || [-2.45, 104.12],
      zoom: activeCorridor.zoom || 9,
      zoomControl: false,
      attributionControl: false,
    })
    mapInstanceRef.current = map

    // Add zoom control at bottom-right
    L.control.zoom({ position: 'bottomright' }).addTo(map)

    // 2. Add high-performance, HTTPS, multi-branch CDN Tile Layer (CartoDB Voyager)
    const tileLayer = L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
      {
        subdomains: 'abcd',
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>',
      }
    )
    tileLayer.addTo(map)

    // Layer group for route lines, areas, and markers
    const layerGroup = L.layerGroup().addTo(map)
    layerGroupRef.current = layerGroup

    // 3. Draw Highway Route Line (Solid line following real highway curvature)
    const rawWaypoints = activeCorridor.pathWaypoints && activeCorridor.pathWaypoints.length > 0
      ? activeCorridor.pathWaypoints
      : activeCorridor.stops.map((s) => [s.lat, s.lng] as [number, number])

    if (rawWaypoints.length > 1) {
      // Glow underlay line
      L.polyline(rawWaypoints, {
        color: activeCorridor.color,
        weight: 9,
        opacity: 0.25,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layerGroup)

      // Solid road line following the real road geometry
      L.polyline(rawWaypoints, {
        color: activeCorridor.color,
        weight: 4.5,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layerGroup)
    }

    // 4. Draw ONLY Customer Locations that have active work to be done!
    activeStops.forEach(({ stop, active, overdue, scheduled }) => {
      // Area Circle (visualizing customer territory)
      const radius = stop.radiusMeters || 6000
      const hasOverdue = overdue > 0
      const areaColor = hasOverdue ? '#ef4444' : activeCorridor.color

      L.circle([stop.lat, stop.lng], {
        radius,
        color: areaColor,
        weight: 1.5,
        opacity: 0.75,
        fillColor: areaColor,
        fillOpacity: 0.08,
        dashArray: '4, 4',
      }).addTo(layerGroup)

      // Self-contained pure SVG/HTML DivIcon (Zero 404 image errors)
      const isHub = stop.id.includes('plb') || stop.name.toLowerCase().includes('hub') || stop.name.toLowerCase().includes('cabang')
      const badgeColor = hasOverdue ? '#ef4444' : activeCorridor.color

      const markerHtml = `
        <div style="
          display: flex;
          flex-direction: column;
          align-items: center;
          transform: translate(-50%, -100%);
          cursor: pointer;
          filter: drop-shadow(0 3px 6px rgba(0,0,0,0.3));
        ">
          <div style="
            background: ${isHub ? '#1e293b' : 'var(--panel, #ffffff)'};
            color: ${isHub ? '#ffffff' : 'var(--text, #0f172a)'};
            border: 2px solid ${badgeColor};
            border-radius: 20px;
            padding: 3px 8px;
            font-size: 11px;
            font-weight: 800;
            white-space: nowrap;
            display: flex;
            align-items: center;
            gap: 4px;
            box-shadow: ${hasOverdue ? '0 0 10px rgba(239, 68, 68, 0.45)' : 'none'};
          ">
            <span>${isHub ? '🏢' : '📍'}</span>
            <span>${stop.name.split('(')[0].trim()}</span>
            ${active > 0 ? `
              <span style="
                background: ${badgeColor};
                color: #ffffff;
                padding: 1px 6px;
                border-radius: 10px;
                font-size: 10px;
                margin-left: 2px;
              ">${active} Unit</span>
            ` : ''}
          </div>
          <div style="
            width: 0;
            height: 0;
            border-left: 6px solid transparent;
            border-right: 6px solid transparent;
            border-top: 7px solid ${badgeColor};
            margin-top: -1px;
          "></div>
        </div>
      `

      const customIcon = L.divIcon({
        html: markerHtml,
        className: 'corridor-custom-marker',
        iconSize: [0, 0],
      })

      const marker = L.marker([stop.lat, stop.lng], { icon: customIcon }).addTo(layerGroup)

      // Interactive Leaflet Popup (No KM distance, only active jobs to be done)
      const popupContent = `
        <div style="font-family: inherit; min-width: 220px; padding: 2px;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px; border-bottom: 1px solid var(--border, #e2e8f0); padding-bottom: 4px;">
            <strong style="font-size: 13px; color: var(--text, #0f172a);">${stop.name}</strong>
            <span style="font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 6px; background: ${hasOverdue ? 'rgba(239,68,68,0.1)' : 'rgba(2,132,199,0.1)'}; color: ${hasOverdue ? '#dc2626' : '#0284c7'};">
              ${hasOverdue ? 'Ada Overdue' : 'Terjadwal'}
            </span>
          </div>
          <p style="margin: 0 0 6px; font-size: 11px; color: var(--muted, #475569);">${stop.areaDescription || stop.zone}</p>
          <div style="background: var(--panel-2, #f8fafc); border-radius: 6px; padding: 6px; font-size: 11.5px; margin-bottom: 8px;">
            <div style="display: flex; justify-content: space-between; font-weight: 700; color: var(--text, #0f172a); margin-bottom: 2px;">
              <span>Akan Dikerjakan:</span>
              <strong>${active} Unit</strong>
            </div>
            ${overdue > 0 ? `
            <div style="display: flex; justify-content: space-between; color: #dc2626;">
              <span>• Overdue:</span>
              <strong>${overdue} Unit</strong>
            </div>` : ''}
            ${scheduled > 0 ? `
            <div style="display: flex; justify-content: space-between; color: #2563eb;">
              <span>• Terjadwal:</span>
              <strong>${scheduled} Unit</strong>
            </div>` : ''}
          </div>
          <div style="font-size: 10px; color: var(--muted, #64748b); font-style: italic;">
            *Pilih titik ini untuk melihat rincian unit di panel samping
          </div>
        </div>
      `
      marker.bindPopup(popupContent)

      marker.on('click', () => {
        setSelectedStopId(stop.id)
      })
    })

    // 5. Fit bounds to active stops
    if (activeStops.length > 0) {
      const stopPoints = activeStops.map((s) => [s.stop.lat, s.stop.lng] as [number, number])
      const bounds = L.latLngBounds(stopPoints)
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 12 })
    }

    // 6. Mitigate modal animation rendering (invalidate size after mounting)
    const timer = setTimeout(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize()
      }
    }, 200)

    return () => {
      clearTimeout(timer)
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove()
        mapInstanceRef.current = null
      }
    }
  }, [activeCorridor, activeStops])

  // Filter plans for side panel based on selected stop or entire corridor
  const displayedPlans = useMemo(() => {
    if (selectedStopId) {
      const found = activeStops.find((s) => s.stop.id === selectedStopId)
      return found ? found.plans : []
    }
    return corridorPlans
  }, [selectedStopId, activeStops, corridorPlans])

  const selectedStopObj = useMemo(() => {
    return activeCorridor.stops.find((s) => s.id === selectedStopId) || null
  }, [activeCorridor, selectedStopId])

  // External live Google Maps Navigation link
  const gMapsLiveUrl = buildCorridorMapsUrl(activeCorridor)

  return (
    <div
      className="overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      style={{
        zIndex: 2050,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        className="modal"
        style={{
          width: '96vw',
          maxWidth: '1440px',
          height: '92vh',
          maxHeight: '900px',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 'var(--radius-lg, 12px)',
          overflow: 'hidden',
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
        }}
      >
        {/* MODAL HEADER */}
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 20px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--panel-2)',
            flexShrink: 0,
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                background: activeCorridor.bgLight,
                color: activeCorridor.color,
                display: 'grid',
                placeItems: 'center',
                fontSize: 18,
                border: `1.5px solid ${activeCorridor.borderLight}`,
              }}
            >
              🗺️
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: 'var(--text)' }}>
                  Peta Provinsi &amp; Rute: {activeCorridor.shortName}
                </h2>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 10,
                    background: activeCorridor.bgLight,
                    color: activeCorridor.color,
                  }}
                >
                  {currentBranch} · {branchName}
                </span>
                {periodFilter?.label && (
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 750,
                      padding: '2px 8px',
                      borderRadius: 10,
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      color: 'var(--text)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <span>📅</span>
                    <span>{periodFilter.label}</span>
                  </span>
                )}
              </div>
              <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'var(--muted)' }}>
                {activeCorridor.roadName} · Start: Cabang Palembang ➔ Waypoints
              </p>
            </div>
          </div>

          {/* Corridor Selection Pills */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {ROUTE_CORRIDORS.map((c) => {
              const isActive = c.id === activeCorridor.id
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedCorridorId(c.id)
                    setSelectedStopId(null)
                  }}
                  style={{
                    fontSize: 11.5,
                    fontWeight: 750,
                    padding: '4px 10px',
                    borderRadius: 8,
                    cursor: 'pointer',
                    transition: 'all 0.15s',
                    border: isActive ? `1.5px solid ${c.color}` : '1px solid var(--border)',
                    background: isActive ? c.bgLight : 'var(--panel)',
                    color: isActive ? c.color : 'var(--muted)',
                  }}
                >
                  {c.shortName}
                </button>
              )
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <a
              href={gMapsLiveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn ghost small"
              style={{ fontSize: 11.5, padding: '5px 10px', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 5 }}
            >
              <span>🧭</span>
              <span>Buka Google Maps</span>
            </a>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              style={{ width: 30, height: 30, borderRadius: '50%', padding: 0, display: 'grid', placeItems: 'center', fontSize: 14 }}
              title="Tutup (Esc)"
            >
              ✕
            </button>
          </div>
        </header>

        {/* MODAL MAIN CONTENT (SPLIT VIEW) */}
        <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
          {/* LEFT: LEAFLET MAP CONTAINER */}
          <div style={{ flex: 1, position: 'relative', minHeight: 0, background: 'var(--panel-2)' }}>
            <div
              ref={mapContainerRef}
              style={{ width: '100%', height: '100%', outline: 'none' }}
            />

            {/* MAP OVERLAY CONTROLS */}
            <div
              style={{
                position: 'absolute',
                top: 14,
                left: 14,
                zIndex: 400,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <button
                type="button"
                onClick={handleResetFocus}
                className="btn small"
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
                  fontSize: 11.5,
                  fontWeight: 750,
                  color: 'var(--text)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 10px',
                  borderRadius: 6,
                }}
              >
                <span>🎯</span>
                <span>Reset Fokus Koridor</span>
              </button>
            </div>

            {/* MAP LEGEND OVERLAY (BOTTOM LEFT) */}
            <div
              style={{
                position: 'absolute',
                bottom: 14,
                left: 14,
                zIndex: 400,
                background: 'var(--panel)',
                backdropFilter: 'blur(6px)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: '8px 12px',
                fontSize: 11,
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
                boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
                color: 'var(--text)',
              }}
            >
              <span style={{ fontWeight: 800, fontSize: 11.5, marginBottom: 2 }}>Legenda Rute &amp; Area:</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 14, height: 4, background: activeCorridor.color, borderRadius: 2 }} />
                <span>Jalur Jalan Raya Utama ({activeCorridor.roadName.split('(')[0].trim()})</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 12, height: 12, borderRadius: '50%', border: `1.5px dashed ${activeCorridor.color}`, background: activeCorridor.bgLight }} />
                <span>Radius Area Kerja Customer (Site)</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#ef4444' }} />
                <span>Titik Ada Overdue (Perlu Prioritas)</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: activeCorridor.color }} />
                <span>Titik Servis Terjadwal</span>
              </div>
            </div>
          </div>

          {/* RIGHT: CORRIDOR TIMELINE & CUSTOMER UNITS PANEL */}
          <aside
            style={{
              width: '380px',
              borderLeft: '1px solid var(--border)',
              background: 'var(--panel)',
              display: 'flex',
              flexDirection: 'column',
              flexShrink: 0,
              minHeight: 0,
            }}
          >
            {/* CORRIDOR QUICK STATS (ONLY ACTIVE WORK TO BE DONE) */}
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid var(--border)',
                background: 'var(--panel-2)',
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 8,
                textAlign: 'center',
              }}
            >
              <div>
                <div style={{ fontSize: 9.5, color: 'var(--text)', fontWeight: 700 }}>AKAN DIKERJAKAN</div>
                <div style={{ fontSize: 16, fontWeight: 800, color: activeCorridor.color }}>{totalCorridorActive}</div>
              </div>
              <div>
                <div style={{ fontSize: 9.5, color: 'var(--danger)', fontWeight: 700 }}>OVERDUE</div>
                <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--danger)' }}>{totalCorridorOverdue}</div>
              </div>
              <div>
                <div style={{ fontSize: 9.5, color: 'var(--accent)', fontWeight: 700 }}>TERJADWAL</div>
                <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--accent)' }}>{totalCorridorScheduled}</div>
              </div>
            </div>

            {/* STOP WAYPOINTS LIST (ONLY ACTIVE STOPS WITH WORK) */}
            <div style={{ padding: '10px 14px 4px', borderBottom: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--text)' }}>
                  📍 Titik Pekerjaan Servis ({activeStops.length} Lokasi):
                </span>
                {selectedStopId && (
                  <button
                    type="button"
                    onClick={() => handleResetFocus()}
                    className="btn ghost small"
                    style={{ fontSize: 10.5, padding: '1px 6px' }}
                  >
                    Tampilkan Semua
                  </button>
                )}
              </div>
              <div
                style={{
                  display: 'flex',
                  gap: 6,
                  overflowX: 'auto',
                  paddingBottom: 6,
                }}
              >
                {activeStops.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', padding: '6px 0' }}>
                    Semua pekerjaan di koridor ini telah selesai / tidak ada servis aktif.
                  </div>
                ) : (
                  activeStops.map(({ stop, active, overdue }) => {
                    const isSelected = selectedStopId === stop.id
                    const hasOverdue = overdue > 0

                    return (
                      <button
                        key={stop.id}
                        type="button"
                        onClick={() => handleFocusStop(stop)}
                        style={{
                          padding: '6px 10px',
                          borderRadius: 6,
                          border: isSelected
                            ? `1.5px solid ${activeCorridor.color}`
                            : '1px solid var(--border)',
                          background: isSelected ? activeCorridor.bgLight : 'var(--panel-2)',
                          color: isSelected ? activeCorridor.color : 'var(--text)',
                          fontSize: 11,
                          fontWeight: 750,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'flex-start',
                          gap: 3,
                          minWidth: '105px',
                          textAlign: 'left',
                          boxShadow: isSelected ? '0 0 0 2px rgba(37,99,235,0.2)' : 'none',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: 9.5 }}>
                          <span style={{ color: hasOverdue ? 'var(--danger)' : 'var(--muted)', fontWeight: 700 }}>
                            {active === 0 ? '🏢 Base' : hasOverdue ? '🔴 Overdue' : '🔵 Terjadwal'}
                          </span>
                          <span style={{ color: hasOverdue ? 'var(--danger)' : activeCorridor.color, fontWeight: 800 }}>
                            {active > 0 ? `${active} Unit` : 'START'}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100px', fontWeight: 800 }}>
                          {stop.name.split('(')[0].trim()}
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </div>

            {/* CUSTOMER PLANS LIST IN CURRENT SELECTION */}
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--text)' }}>
                  {selectedStopObj ? `Daftar Unit di ${selectedStopObj.name}:` : 'Unit Akan Dikerjakan di Koridor Ini:'}
                </span>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {displayedPlans.length} Unit Aktif
                </span>
              </div>

              {displayedPlans.length === 0 ? (
                <div style={{ padding: '30px 10px', textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                  <span>✓</span> Tidak ada agenda servis aktif pada titik ini.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {displayedPlans.map((plan) => {
                    const unit = db.units.find((u) => u.id === plan.unitId)
                    const cName = unit ? customerName(db, unit.customerId) : (plan.customerName || 'Customer')
                    const date = effDate(db, plan, today)
                    const isOverdue = plan.status !== 'done' && date < today
                    const isDone = plan.status === 'done'

                    return (
                      <div
                        key={plan.id}
                        style={{
                          background: 'var(--panel-2)',
                          border: `1px solid ${isOverdue ? 'var(--danger)' : 'var(--border)'}`,
                          borderRadius: 8,
                          padding: '8px 10px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                          boxShadow: isOverdue ? '0 0 6px rgba(239, 68, 68, 0.15)' : 'none',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--text)' }}>
                            {cName}
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 750,
                              padding: '1px 6px',
                              borderRadius: 8,
                              background: isOverdue ? 'rgba(239,68,68,0.12)' : isDone ? 'rgba(34,197,94,0.12)' : 'rgba(37,99,235,0.1)',
                              color: isOverdue ? 'var(--danger)' : isDone ? 'var(--good)' : 'var(--accent)',
                            }}
                          >
                            {isOverdue ? 'Overdue' : isDone ? 'Selesai' : 'Terjadwal'}
                          </span>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)' }}>
                          <span>
                            {unit?.model || 'Unit'} · <span style={{ fontFamily: 'var(--font-mono)' }}>{unit?.serial || plan.unitId}</span>
                          </span>
                          <span>{plan.serviceType || plan.job || 'PS'}</span>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10.5, borderTop: '1px solid var(--border)', paddingTop: 4, marginTop: 2 }}>
                          <span style={{ color: isOverdue ? 'var(--danger)' : 'var(--muted)' }}>
                            📅 {date} {isOverdue && `(${Math.abs(diffDays(today, date))}h telat)`}
                          </span>
                          {onSelectPlan && (
                            <button
                              type="button"
                              onClick={() => onSelectPlan(plan)}
                              className="btn ghost small"
                              style={{ fontSize: 10, padding: '1px 6px' }}
                            >
                              Detail Unit →
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* PANEL FOOTER */}
            <div
              style={{
                padding: '10px 14px',
                borderTop: '1px solid var(--border)',
                background: 'var(--panel-2)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                Lokasi Kerja: <strong>{activeStops.length} Titik Customer</strong>
              </span>
              <a
                href={gMapsLiveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn primary small"
                style={{ fontSize: 11, padding: '4px 10px', textDecoration: 'none' }}
              >
                🗺️ Navigasi GPS
              </a>
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}

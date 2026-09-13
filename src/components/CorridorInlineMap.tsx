import { useEffect, useRef, useState, useMemo } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { RouteCorridor, RouteStop } from '../corridors'
import type { ServicePlan } from '../types'

export interface CorridorInlineMapProps {
  corridor: RouteCorridor
  selectedStopId: string | null
  onSelectStop: (stop: RouteStop) => void
  plansHierarchy: Array<{
    zoneName: string
    totalZonePlans: number
    overdueCount: number
    doneCount: number
    customers: Array<{
      customerId?: string
      customerName: string
      location: string
      plans: ServicePlan[]
    }>
  }>
  onOpenFullMap?: () => void
}

export function CorridorInlineMap({
  corridor,
  selectedStopId,
  onSelectStop,
  plansHierarchy,
  onOpenFullMap,
}: CorridorInlineMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const mapInstanceRef = useRef<L.Map | null>(null)
  const layerGroupRef = useRef<L.LayerGroup | null>(null)
  const [isExpanded, setIsExpanded] = useState(true)
  const [isTall, setIsTall] = useState(false)

  // Hitung data dan status pekerjaan untuk masing-masing titik stop pada koridor
  const stopStats = useMemo(() => {
    return corridor.stops.map((stop) => {
      const isHub =
        stop.id.includes('plb') ||
        stop.name.toLowerCase().includes('hub') ||
        stop.name.toLowerCase().includes('cabang')

      const matchingZg = plansHierarchy.find((zg) => {
        const zName = zg.zoneName.toLowerCase()
        const sZone = stop.zone.toLowerCase()
        const sName = stop.name.toLowerCase()
        return (
          zName.includes(sZone) ||
          sZone.includes(zName) ||
          sName.includes(zName) ||
          zName.includes(sName) ||
          (stop.customerMatch &&
            stop.customerMatch.some((cm) =>
              zg.customers.some((cg) => cg.customerName.toLowerCase().includes(cm.toLowerCase()))
            ))
        )
      })

      const activePlans = matchingZg ? matchingZg.totalZonePlans - matchingZg.doneCount : 0
      const overduePlans = matchingZg ? matchingZg.overdueCount : 0
      const customerNames = matchingZg
        ? matchingZg.customers.map((c) => c.customerName)
        : stop.customerMatch || []

      // Nama singkat dan bersih untuk label pin
      const cleanShortName = isHub ? 'Cabang Palembang' : stop.name.split('(')[0].trim()

      return {
        stop,
        isHub,
        active: activePlans,
        overdue: overduePlans,
        customers: customerNames,
        zoneName: matchingZg?.zoneName || stop.zone,
        cleanShortName,
      }
    })
  }, [corridor, plansHierarchy])

  const totalActiveInCorridor = stopStats.reduce((acc, s) => acc + s.active, 0)
  const totalOverdueInCorridor = stopStats.reduce((acc, s) => acc + s.overdue, 0)

  // Initialize and update Leaflet Map
  useEffect(() => {
    if (!mapContainerRef.current || !isExpanded) return

    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove()
      mapInstanceRef.current = null
    }

    // 1. Inisialisasi peta Leaflet
    const map = L.map(mapContainerRef.current, {
      center: corridor.center || [-2.45, 104.12],
      zoom: corridor.zoom || 9,
      zoomControl: false,
      attributionControl: false,
      scrollWheelZoom: false,
    })
    mapInstanceRef.current = map

    L.control.zoom({ position: 'bottomright' }).addTo(map)

    // 2. Tile layer CartoDB Voyager bersih & tajam
    const tileLayer = L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
      {
        subdomains: 'abcd',
        maxZoom: 19,
      }
    )
    tileLayer.addTo(map)

    const layerGroup = L.layerGroup().addTo(map)
    layerGroupRef.current = layerGroup

    // 3. Gambar Garis Jalur Rute Utama Mengikuti Lekuk Jalan Asli
    const rawWaypoints =
      corridor.pathWaypoints && corridor.pathWaypoints.length > 0
        ? corridor.pathWaypoints
        : corridor.stops.map((s) => [s.lat, s.lng] as [number, number])

    if (rawWaypoints.length > 1) {
      // Glow underlay polyline
      L.polyline(rawWaypoints, {
        color: corridor.color,
        weight: 7,
        opacity: 0.2,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layerGroup)

      // Solid road line
      L.polyline(rawWaypoints, {
        color: corridor.color,
        weight: 4,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layerGroup)
    }

    // 4. HANYA gambar titik lokasi Customer yang memiliki pekerjaan aktif ATAU Hub Keberangkatan
    const activeStopsToRender = stopStats.filter((s) => s.isHub || s.active > 0)

    activeStopsToRender.forEach(({ stop, isHub, active, overdue, customers, cleanShortName }) => {
      const hasOverdue = overdue > 0
      const isCurrentlySelected = selectedStopId === stop.id
      const markerColor = isHub ? '#0f172a' : hasOverdue ? '#ef4444' : corridor.color

      // HANYA gambar lingkaran radius wilayah operasional jika titik ini sedang DIPILIH
      // agar peta tidak tertutup oleh tumpukan lingkaran kabur
      if (isCurrentlySelected && !isHub) {
        L.circle([stop.lat, stop.lng], {
          radius: stop.radiusMeters || 6000,
          color: markerColor,
          weight: 2,
          opacity: 0.85,
          fillColor: markerColor,
          fillOpacity: 0.12,
          dashArray: '5, 5',
        }).addTo(layerGroup)
      }

      // Desain Marker: Ringkas, Padat, Rapi (Tidak menutupi peta)
      let markerHtml = ''
      if (isHub) {
        // Marker Hub Asal (Cabang Palembang / Basecamp Lampung)
        markerHtml = `
          <div style="
            display: flex;
            flex-direction: column;
            align-items: center;
            transform: translate(-50%, -100%);
            cursor: pointer;
            filter: drop-shadow(0 2px 5px rgba(0,0,0,0.3));
          ">
            <div style="
              background: #0f172a;
              color: #ffffff;
              border: 1.5px solid #38bdf8;
              border-radius: 14px;
              padding: 2px 7px;
              font-size: 10.5px;
              font-weight: 750;
              white-space: nowrap;
              display: flex;
              align-items: center;
              gap: 4px;
            ">
              <span style="font-size: 11px;">🏢</span>
              <span>${cleanShortName}</span>
              ${active > 0 ? `
                <span style="
                  background: ${hasOverdue ? '#ef4444' : '#38bdf8'};
                  color: ${hasOverdue ? '#ffffff' : '#0f172a'};
                  padding: 1px 5px;
                  border-radius: 8px;
                  font-size: 9px;
                  font-weight: 800;
                ">${hasOverdue ? `! ${active}` : active}</span>
              ` : ''}
            </div>
            <div style="
              width: 0;
              height: 0;
              border-left: 4px solid transparent;
              border-right: 4px solid transparent;
              border-top: 5px solid #0f172a;
              margin-top: -1px;
            "></div>
          </div>
        `
      } else {
        // Marker Titik Customer dengan Pekerjaan Aktif
        markerHtml = `
          <div style="
            display: flex;
            flex-direction: column;
            align-items: center;
            transform: translate(-50%, -100%);
            cursor: pointer;
            filter: drop-shadow(0 2px 5px rgba(0,0,0,0.25));
            transition: transform 0.15s ease;
          ">
            <div style="
              background: #ffffff;
              color: #0f172a;
              border: ${isCurrentlySelected ? '2.5px solid #2563eb' : `1.5px solid ${markerColor}`};
              border-radius: 14px;
              padding: 2px 6px;
              font-size: 10px;
              font-weight: 750;
              white-space: nowrap;
              display: flex;
              align-items: center;
              gap: 4px;
              box-shadow: ${isCurrentlySelected ? '0 0 10px rgba(37, 99, 235, 0.5)' : hasOverdue ? '0 0 8px rgba(239, 68, 68, 0.35)' : 'none'};
            ">
              <span style="font-size: 10px;">📍</span>
              <span>${cleanShortName}</span>
              <span style="
                background: ${hasOverdue ? '#ef4444' : corridor.color};
                color: #ffffff;
                padding: 1px 5px;
                border-radius: 8px;
                font-size: 9px;
                font-weight: 800;
              ">${hasOverdue ? `! ${active}` : active}</span>
            </div>
            <div style="
              width: 0;
              height: 0;
              border-left: 4px solid transparent;
              border-right: 4px solid transparent;
              border-top: 5px solid ${isCurrentlySelected ? '#2563eb' : markerColor};
              margin-top: -1px;
            "></div>
          </div>
        `
      }

      const customIcon = L.divIcon({
        html: markerHtml,
        className: `corridor-stop-marker-${stop.id}`,
        iconSize: [0, 0],
      })

      const zIndex = isCurrentlySelected ? 1000 : isHub ? 900 : active > 0 ? 500 : 100

      const marker = L.marker([stop.lat, stop.lng], {
        icon: customIcon,
        zIndexOffset: zIndex,
      }).addTo(layerGroup)

      // Tooltip ringan saat kursor didekatkan (tidak menutupi peta saat tidak di-hover)
      const tooltipText = isHub
        ? '🏢 Cabang Palembang (Titik Keberangkatan)'
        : `${stop.name} ${customers.length > 0 ? `(${customers.join(', ')})` : ''} • ${active} Unit Servis`

      marker.bindTooltip(tooltipText, {
        direction: 'top',
        offset: [0, isHub || active > 0 ? -22 : -8],
        opacity: 0.95,
      })

      // Klik marker: langsung pilih stop dan scroll ke pekerjaan di bawah
      marker.on('click', () => {
        onSelectStop(stop)
        map.flyTo([stop.lat, stop.lng], Math.max(map.getZoom(), 11), { duration: 0.5 })
      })

      // Popup interaktif saat diklik
      const popupHtml = `
        <div style="font-family: inherit; min-width: 210px; padding: 2px;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border, #e2e8f0); padding-bottom: 5px; margin-bottom: 6px;">
            <strong style="font-size: 12px; color: var(--text, #0f172a);">${stop.name}</strong>
            <span style="font-size: 9px; font-weight: 800; padding: 1.5px 5px; border-radius: 6px; background: ${hasOverdue ? '#fee2e2' : '#e0f2fe'}; color: ${hasOverdue ? '#b91c1c' : '#0369a1'};">
              ${isHub ? 'START' : `${stop.kmFromHub} km`}
            </span>
          </div>
          <div style="font-size: 11px; color: var(--muted, #475569); margin-bottom: 6px; line-height: 1.4;">
            ${isHub ? 'Pangkalan awal keberangkatan teknisi' : customers.length > 0 ? `Customer: <strong>${customers.join(', ')}</strong>` : 'Titik singgah rute koridor'}
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center; background: var(--panel-2, #f8fafc); padding: 4px 8px; border-radius: 6px; margin-bottom: 8px;">
            <span style="font-size: 11px; font-weight: 600; color: var(--text, #334155);">Pekerjaan Aktif:</span>
            <span style="font-size: 11.5px; font-weight: 800; color: ${hasOverdue ? '#dc2626' : '#0284c7'};">
              ${active} Unit ${hasOverdue ? `(${overdue} Overdue)` : ''}
            </span>
          </div>
          <button
            type="button"
            id="btn-scroll-${stop.id}"
            style="
              width: 100%;
              padding: 5px 8px;
              background: #0284c7;
              color: #ffffff;
              border: none;
              border-radius: 6px;
              font-size: 11px;
              font-weight: 700;
              cursor: pointer;
            "
          >
            Buka List Pekerjaan di Bawah 👇
          </button>
        </div>
      `

      marker.bindPopup(popupHtml)
      marker.on('popupopen', () => {
        const btn = document.getElementById(`btn-scroll-${stop.id}`)
        if (btn) {
          btn.onclick = () => {
            onSelectStop(stop)
          }
        }
      })
    })

    // Fit bounds pada titik-titik customer aktif & hub keberangkatan
    const activePoints = activeStopsToRender.map((s) => [s.stop.lat, s.stop.lng] as [number, number])
    if (activePoints.length > 0) {
      const bounds = L.latLngBounds(activePoints)
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 })
    }

    const timer = setTimeout(() => {
      map.invalidateSize()
    }, 100)

    return () => {
      clearTimeout(timer)
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove()
        mapInstanceRef.current = null
      }
    }
  }, [corridor, isExpanded, selectedStopId])

  // Sinkronisasi posisi zoom/fly saat selectedStopId berubah
  useEffect(() => {
    if (!mapInstanceRef.current || !selectedStopId) return
    const target = corridor.stops.find((s) => s.id === selectedStopId)
    if (target) {
      mapInstanceRef.current.flyTo([target.lat, target.lng], Math.max(mapInstanceRef.current.getZoom(), 11), {
        duration: 0.5,
      })
    }
  }, [selectedStopId, corridor])

  // Handler reset bounds
  const handleResetBounds = () => {
    if (!mapInstanceRef.current) return
    const activeStopsToRender = stopStats.filter((s) => s.isHub || s.active > 0)
    const activePoints = activeStopsToRender.map((s) => [s.stop.lat, s.stop.lng] as [number, number])
    if (activePoints.length > 0) {
      const bounds = L.latLngBounds(activePoints)
      mapInstanceRef.current.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 })
    }
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        borderRadius: '8px',
        overflow: 'hidden',
        border: `1.5px solid ${corridor.borderLight}`,
        background: 'var(--panel)',
        boxShadow: 'var(--shadow-sm)',
        marginTop: '6px',
        marginBottom: '6px',
      }}
    >
      {/* Header Bar Peta Visual */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          padding: '8px 12px',
          background: corridor.bgLight,
          borderBottom: isExpanded ? `1px solid ${corridor.borderLight}` : 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '14px' }}>🗺️</span>
          <span style={{ fontWeight: 800, fontSize: '12px', color: corridor.color }}>
            Peta Rute: Cabang Palembang ➔ Lokasi Customer
          </span>
          <span
            style={{
              fontSize: '10px',
              fontWeight: 700,
              padding: '1px 6px',
              borderRadius: '10px',
              background: totalOverdueInCorridor > 0 ? 'var(--danger)' : corridor.color,
              color: '#ffffff',
            }}
          >
            {totalActiveInCorridor} Unit Aktif
          </span>
          <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
            • <em>Klik pin lokasi untuk membuka pekerjaan di bawah</em>
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            className="btn small ghost"
            onClick={handleResetBounds}
            style={{ fontSize: '11px', padding: '3px 8px' }}
            title="Pusatkan kembali tampilan rute koridor"
          >
            🎯 Pusatkan
          </button>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => {
              setIsTall((prev) => !prev)
              setTimeout(() => mapInstanceRef.current?.invalidateSize(), 150)
            }}
            style={{ fontSize: '11px', padding: '3px 8px' }}
            title={isTall ? 'Perkecil tinggi peta' : 'Perbesar tinggi peta'}
          >
            {isTall ? '↕ Normal (360px)' : '↕ Luas (480px)'}
          </button>
          {onOpenFullMap && (
            <button
              type="button"
              className="btn small ghost"
              onClick={onOpenFullMap}
              style={{ fontSize: '11px', padding: '3px 8px', fontWeight: 700 }}
              title="Buka Peta Ukuran Penuh (Fullscreen Modal)"
            >
              ⛶ Layar Penuh
            </button>
          )}
          <button
            type="button"
            className="btn small ghost"
            onClick={() => setIsExpanded((prev) => !prev)}
            style={{ fontSize: '11px', padding: '3px 8px' }}
            title={isExpanded ? 'Sembunyikan tampilan peta' : 'Tampilkan peta'}
          >
            {isExpanded ? '▲ Lipat' : '▼ Buka Peta'}
          </button>
        </div>
      </div>

      {/* Kontainer Peta Leaflet: Tanpa overlay yang menutupi peta! */}
      {isExpanded && (
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: isTall ? '480px' : '360px',
            background: 'var(--panel-2)',
            transition: 'height 0.2s ease',
          }}
        >
          <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />
        </div>
      )}
    </div>
  )
}

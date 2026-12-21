import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './MapView.css';

// Default center: Sri Lanka
const DEFAULT_CENTER = [7.8731, 80.7718];
const DEFAULT_ZOOM = 8;
const validPosition = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function makeStopIcon(stop, index) {
  const typeClass =
    stop.type === 'origin'
      ? 'mv-stop--origin'
      : stop.type === 'destination'
        ? 'mv-stop--destination'
        : '';
  const badge = stop.type === 'origin' ? 'A' : stop.type === 'destination' ? 'B' : String(stop.order ?? index + 1);
  return L.divIcon({
    className: '',
    html: `<div class="mv-stop ${typeClass}">${escapeHtml(badge)}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
  });
}

function makePinIcon(pin) {
  const kind = pin.kind === 'dropoff' ? 'dropoff' : pin.kind === 'sos' ? 'sos' : 'pickup';
  return L.divIcon({
    className: '',
    html: `<div class="mv-pin mv-pin--${kind}"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 16],
    popupAnchor: [0, -14],
  });
}

function makeVehicleIcon(marker, selected) {
  const statusCls =
    marker.status === 'sos'
      ? 'mv-vehicle--sos'
      : marker.status === 'delayed'
        ? 'mv-vehicle--delayed'
        : '';
  const approxCls = marker.approximate ? 'mv-vehicle--approx' : '';
  const selCls = selected ? 'mv-vehicle--selected' : '';
  const shortText = marker.badge || (marker.status === 'sos' ? 'SOS' : '🚗');
  return L.divIcon({
    className: '',
    html: `<div class="mv-vehicle ${statusCls} ${approxCls} ${selCls}">${escapeHtml(shortText)}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -14],
  });
}

function makeClusterIcon(items) {
  const hasSos = items.some((m) => m.status === 'sos');
  const hasDelayed = items.some((m) => m.status === 'delayed');
  const cls = hasSos ? 'mv-cluster--sos' : hasDelayed ? 'mv-cluster--delayed' : '';
  return L.divIcon({
    className: '',
    html: `<div class="mv-cluster ${cls}">${items.length}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

// Simple zoom-aware grid clustering so zoomed-out views stay uncluttered
function clusterMarkers(markers, zoom, enableClustering) {
  if (!enableClustering || zoom >= 10 || markers.length <= 1) {
    return markers.map((m) => ({ type: 'single', marker: m }));
  }
  const cellSize = zoom <= 7 ? 0.35 : zoom === 8 ? 0.2 : 0.1;
  const buckets = new Map();
  for (const m of markers) {
    const key = `${Math.round(m.lat / cellSize)}:${Math.round(m.lng / cellSize)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(m);
  }
  const result = [];
  for (const group of buckets.values()) {
    if (group.length === 1) {
      result.push({ type: 'single', marker: group[0] });
    } else {
      const lat = group.reduce((s, m) => s + m.lat, 0) / group.length;
      const lng = group.reduce((s, m) => s + m.lng, 0) / group.length;
      result.push({ type: 'cluster', lat, lng, items: group });
    }
  }
  return result;
}

/*
  Shared Map component (owned by Member 3, used by P11, P13, P14).
  Props:
    routes: [{ id, points: [[lat, lng], ...], color?, dashed? }]
    stops: [{ id, name, lat, lng, order?, durationMin?, type?: 'origin'|'stop'|'destination' }]
    pins: [{ id, label, sublabel?, lat, lng, kind?: 'pickup'|'dropoff'|'sos' }]
    liveMarkers: [{ id, label, badge?, lat, lng, status?: 'normal'|'delayed'|'sos', approximate?, accuracyMeters? }]
    selectedMarkerId: string | null
    onSelectMarker: (marker) => void
    cluster: boolean (default false; true for P13 Live monitoring)
    height: number | string (default 360)
    fitKey: any value — when it changes, map fits bounds to visible geometry
    legend: boolean (default true)
    ariaLabel: string
*/
export default function MapView({
  routes = [],
  stops = [],
  pins = [],
  liveMarkers = [],
  selectedMarkerId = null,
  onSelectMarker,
  cluster = false,
  height = 360,
  fitKey = null,
  legend = true,
  ariaLabel = 'Interactive route and vehicle map',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const lastFitRef = useRef(Symbol());
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);
    const onZoom = () => setZoom(map.getZoom());
    map.on('zoomend', onZoom);

    mapRef.current = map;
    layerRef.current = layer;

    return () => {
      map.off('zoomend', onZoom);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      lastFitRef.current = Symbol();
    };
  }, []);

  // Re-render overlays whenever data, selection or zoom changes
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const allCoords = [];

    // 1. Route polylines
    for (const r of routes) {
      const points = (r.points || []).filter(pt => Array.isArray(pt) && validPosition(pt[0], pt[1]));
      if (points.length < 2) continue;
      L.polyline(points, {
        color: r.color || '#5b4bdb',
        weight: r.weight || 4,
        opacity: 0.85,
        dashArray: r.dashed ? '6 6' : undefined,
      }).addTo(layer);
      points.forEach((pt) => allCoords.push(pt));
    }

    // 2. Planned stops
    stops.forEach((s, i) => {
      if (!validPosition(s.lat, s.lng)) return;
      allCoords.push([s.lat, s.lng]);
      const m = L.marker([s.lat, s.lng], { icon: makeStopIcon(s, i) }).addTo(layer);
      const durationText = s.durationMin ? ` · ${s.durationMin} min stop` : '';
      m.bindPopup(`<strong>${escapeHtml(s.name)}</strong><br/>${escapeHtml(s.timeLabel || '')}${durationText}`);
    });

    // 3. Pickup / drop-off / SOS pins
    for (const p of pins) {
      if (!validPosition(p.lat, p.lng)) continue;
      allCoords.push([p.lat, p.lng]);
      const m = L.marker([p.lat, p.lng], { icon: makePinIcon(p) }).addTo(layer);
      m.bindPopup(
        `<strong>${escapeHtml(p.label)}</strong>${p.sublabel ? `<br/>${escapeHtml(p.sublabel)}` : ''}`
      );
    }

    // 4. Live vehicle markers (with optional clustering and ~1 km privacy radius)
    const grouped = clusterMarkers(
      liveMarkers.filter((m) => validPosition(m.lat, m.lng)),
      zoom,
      cluster
    );

    for (const item of grouped) {
      if (item.type === 'cluster') {
        allCoords.push([item.lat, item.lng]);
        const cm = L.marker([item.lat, item.lng], { icon: makeClusterIcon(item.items) }).addTo(layer);
        cm.on('click', () => {
          map.setView([item.lat, item.lng], Math.min(map.getZoom() + 2, 13));
        });
        cm.bindTooltip(`${item.items.length} active rides — click to zoom`);
      } else {
        const vm = item.marker;
        allCoords.push([vm.lat, vm.lng]);
        if (vm.approximate) {
          L.circle([vm.lat, vm.lng], {
            radius: vm.accuracyMeters || 1000,
            color: vm.status === 'sos' ? '#dc2626' : '#5b4bdb',
            weight: 1.5,
            dashArray: '4 4',
            fillColor: vm.status === 'sos' ? '#dc2626' : '#5b4bdb',
            fillOpacity: 0.1,
          }).addTo(layer);
        }
        const marker = L.marker([vm.lat, vm.lng], {
          icon: makeVehicleIcon(vm, vm.id === selectedMarkerId),
          zIndexOffset: vm.status === 'sos' ? 900 : vm.id === selectedMarkerId ? 500 : 100,
        }).addTo(layer);

        if (onSelectMarker) {
          marker.on('click', () => onSelectMarker(vm));
        }
        marker.bindTooltip(`${escapeHtml(vm.label || vm.id)}${vm.approximate ? ' (approx. ~1 km)' : ''}`);
      }
    }

    // Fit map bounds once per fitKey change
    if (allCoords.length > 0 && lastFitRef.current !== fitKey) {
      lastFitRef.current = fitKey;
      const bounds = L.latLngBounds(allCoords);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13 });
    }
  }, [routes, stops, pins, liveMarkers, selectedMarkerId, cluster, zoom, fitKey, onSelectMarker]);

  return (
    <div className="mapview" style={{ height }} role="region" aria-label={ariaLabel}>
      <div ref={containerRef} className="mapview__canvas" />
      {legend && (
        <div className="mapview__legend" aria-hidden="true">
          {stops.length > 0 && (
            <span className="mapview__legend-item">
              <span className="mapview__dot mapview__dot--stop" /> Stops
            </span>
          )}
          {pins.some((p) => p.kind === 'pickup') && (
            <span className="mapview__legend-item">
              <span className="mapview__dot mapview__dot--pickup" /> Pickup
            </span>
          )}
          {pins.some((p) => p.kind === 'dropoff') && (
            <span className="mapview__legend-item">
              <span className="mapview__dot mapview__dot--dropoff" /> Drop-off
            </span>
          )}
          {liveMarkers.length > 0 && (
            <>
              <span className="mapview__legend-item">
                <span className="mapview__dot mapview__dot--normal" /> In progress
              </span>
              <span className="mapview__legend-item">
                <span className="mapview__dot mapview__dot--delayed" /> Delayed
              </span>
              <span className="mapview__legend-item">
                <span className="mapview__dot mapview__dot--sos" /> SOS
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

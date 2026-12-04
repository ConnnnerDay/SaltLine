'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { milesBetween } from '@/lib/geo'
import { geoAlbersUsa, geoPath, type GeoProjection, type GeoStreamWrapper } from 'd3-geo'
import { feature, mesh } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import usStates from 'us-atlas/states-10m.json'
import { cx } from './ui/cx'
import { distance, localizeText, type Units } from '@/lib/units'
import type { ResolvedLocation } from '@/app/api/locations/resolve/route'

/**
 * A clickable map of the curated spots, for picking one by where it is
 * rather than by name (the setup wizard's "home spot" step and "Find your
 * spot"). Drawn here -- US states from the us-atlas dataset projected with
 * d3-geo's Albers USA (Hawaii as an inset) -- so there is no map-tile
 * server to depend on and no change to the site's CSP.
 *
 * Coast buttons zoom the view to fit that coast's spots, then state
 * buttons zoom further, so neighboring beaches (often 10-20 miles
 * apart) separate enough to pick. Each spot is a
 * real <button> with a label (keyboard and screen-reader friendly);
 * hovering or focusing one names it, and clicking picks it.
 *
 * Tapping anywhere else drops a pin there and lists the closest spots to
 * it, with distances -- "I fish near here, what's closest?" -- and when
 * the selection changes from outside (a search, a saved home spot) the
 * map zooms to that spot's state so its neighbors are in view. "Fish
 * right at my pin" resolves the pin itself into a spot (apps/api builds a
 * forecast for any coastal point from its nearest NOAA stations), for
 * anglers whose water is between the curated spots.
 */

export type MapSpot = {
  id: string
  name: string
  state: string
  lat: number
  lng: number
  conditions_region?: string
}

const COASTS: { key: string; label: string; match: (spot: MapSpot) => boolean }[] = [
  { key: 'all', label: 'All', match: () => true },
  { key: 'atlantic', label: 'Atlantic', match: (s) => (s.conditions_region ?? '').startsWith('atlantic') },
  { key: 'gulf', label: 'Gulf', match: (s) => s.conditions_region === 'gulf' },
  { key: 'pacific', label: 'Pacific', match: (s) => (s.conditions_region ?? '').startsWith('pacific') },
  { key: 'alaska', label: 'Alaska', match: (s) => s.conditions_region === 'alaska' },
  { key: 'hawaii', label: 'Hawaii', match: (s) => (s.conditions_region ?? '').startsWith('hawaii') },
]

const WIDTH = 960
const NEAREST = 3
/** A tap this close to a dot (in px) picks it rather than dropping a pin. */
const SNAP_PX = 24
/** A tap farther than this from every spot drops no pin. */
const FAR_MILES = 100
const ZOOM_BUTTON =
  'flex h-9 w-9 items-center justify-center text-text hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring disabled:text-text-muted/50'
/** How far in the map zooms past a coast or state's own fit. */
const MAX_ZOOM = 8
/** Dots closer than this on screen (px) join a numbered group. */
const GROUP_PX = 18
/** The zoom controls' footprint (px), to keep them off the dots. */
const CONTROLS_PX: [number, number] = [52, 112]
type Corner = 'tr' | 'br' | 'tl' | 'bl'
const CORNER_CLASS: Record<Corner, string> = {
  tr: 'right-2 top-2',
  br: 'right-2 bottom-2',
  tl: 'left-2 top-2',
  bl: 'left-2 bottom-2',
}


function coastOf(spot: MapSpot): string {
  return COASTS.find((c) => c.key !== 'all' && c.match(spot))?.key ?? 'all'
}
/** The whole-country view's height; a coast or state view takes the
 * shape of what's in it (see the projection below). */
const HEIGHT = 600

// The topology is static, so its GeoJSON is built once.
const topology = usStates as unknown as Topology<{ states: GeometryCollection; nation: GeometryCollection }>
/**
 * A projection stream that skips points within `min` viewBox units of the
 * last one kept. The dataset is print-map detail; at this map's size
 * (960 units wide, shown at phone width) neighbouring points are often
 * under a pixel apart. Halves the coastline path with no visible change.
 */
function thinned(projection: GeoProjection, min: number): GeoStreamWrapper {
  return {
    stream(sink) {
      let lastX: number | undefined
      let lastY = 0
      return projection.stream({
        point(x, y) {
          if (lastX === undefined || Math.abs(x - lastX) + Math.abs(y - lastY) >= min) {
            sink.point(x, y)
            lastX = x
            lastY = y
          }
        },
        lineStart() {
          lastX = undefined
          sink.lineStart()
        },
        lineEnd: () => sink.lineEnd(),
        polygonStart: () => sink.polygonStart(),
        polygonEnd: () => sink.polygonEnd(),
        sphere: () => sink.sphere?.(),
      })
    },
  }
}

const subscribeNever = () => () => {}

const STATES = feature(topology, topology.objects.states)
const BORDERS = mesh(topology, topology.objects.states, (a, b) => a !== b)
// geoAlbersUsa draws Alaska and Hawaii as insets side by side, so a view
// zoomed to one shows a corner of the other: drop it (FIPS 02, 15).
const withoutState = (fips: string) => ({ ...STATES, features: STATES.features.filter((f) => f.id !== fips) })
const LAND_FOR: Record<string, typeof STATES> = {
  alaska: withoutState('15'),
  hawaii: withoutState('02'),
}

export function SpotMap({
  spots,
  selectedId,
  onSelect,
  units = 'imperial',
}: {
  units?: Units
  spots: MapSpot[]
  selectedId?: string | null
  onSelect: (spot: MapSpot) => void
}) {
  const [coast, setCoast] = useState('all')
  // false while server-rendering and hydrating, true in the browser after.
  const drawLand = useSyncExternalStore(subscribeNever, () => true, () => false)
  const [state, setState] = useState<string | null>(null)
  const [hovered, setHovered] = useState<MapSpot | null>(null)
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null)
  const [pinStatus, setPinStatus] = useState<'idle' | 'resolving' | 'error'>('idle')
  const [pinError, setPinError] = useState<string | null>(null)
  const [custom, setCustom] = useState<MapSpot | null>(null)
  const [tooFar, setTooFar] = useState(false)
  // The selection this map last zoomed for (or picked itself): when the
  // selection changes from outside -- a search, a saved home spot -- the
  // map zooms to that spot's state, so it shows among its neighbors.
  const [zoomedFor, setZoomedFor] = useState<string | null>(null)
  // The map's on-screen width, to place the spot names without overlaps.
  const frame = useRef<HTMLDivElement>(null)
  const [mapWidth, setMapWidth] = useState(0)
  useEffect(() => {
    const node = frame.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => setMapWidth(entry.contentRect.width))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  if (selectedId && selectedId !== zoomedFor) {
    const spot = spots.find((s) => s.id === selectedId)
    if (spot) {
      setZoomedFor(selectedId)
      setCoast(coastOf(spot))
      setState(spot.state)
      movePin(null)
    }
  }
  const coasts = COASTS.filter((c) => c.key === 'all' || spots.some(c.match))
  const onCoast = spots.filter(COASTS.find((c) => c.key === coast)!.match)
  // States on this coast in the order you'd drive the coast: north to
  // south on the Atlantic and Pacific, east to west along the Gulf (the
  // data's own order jumped around: NY, NJ ... then ME, MA).
  const states = coast === 'all' ? [] : statesAlong(onCoast, coast === 'gulf')
  const visible = state ? onCoast.filter((spot) => spot.state === state) : onCoast

  const { points, projection, height } = useMemo(() => {
    const coastMatch = COASTS.find((c) => c.key === coast)!.match
    const inView = spots.filter((spot) => coastMatch(spot) && (!state || spot.state === state))
    const projection = geoAlbersUsa()
    // Fit the visible spots, each padded by ~0.25 degrees so a state
    // with one spot (or a tight cluster) doesn't zoom in absurdly far.
    // Hawaii's spots are on the islands' edges with the Big Island
    // running ~0.75 degrees south of Kona, so it gets more room.
    const degrees = coast === 'hawaii' && !state ? 0.8 : 0.25
    const around = inView.flatMap((s) => [
      [s.lng - degrees, s.lat - degrees],
      [s.lng + degrees, s.lat + degrees],
    ])
    const fitTo =
      coast === 'all'
        ? STATES
        : {
            type: 'Feature' as const,
            properties: {},
            geometry: { type: 'MultiPoint' as const, coordinates: around },
          }
    const pad = coast === 'all' ? 12 : 48
    // A tall coast (the Pacific, the Atlantic) in a wide box is a thin
    // strip on a phone, so the box takes the view's own shape: up to
    // 1.5x as tall as wide on narrow screens, 0.75x on wide ones.
    let height = HEIGHT
    if (coast !== 'all') {
      projection.fitWidth(WIDTH - 2 * pad, fitTo)
      const [[x0, y0], [x1, y1]] = geoPath(projection).bounds(fitTo)
      const shape = (y1 - y0) / Math.max(1, x1 - x0)
      const narrow = mapWidth > 0 && mapWidth < 640
      height = Math.round(WIDTH * Math.min(Math.max(shape, 0.5), narrow ? 1.5 : 0.75))
    }
    projection.fitExtent(
      [
        [pad, pad],
        [WIDTH - pad, height - pad],
      ],
      fitTo,
    )
    const points = new Map<string, [number, number]>()
    for (const spot of spots) {
      const xy = projection([spot.lng, spot.lat])
      // Rounded: the server and the browser disagree in the last float
      // digit, which React reports as a hydration mismatch.
      if (xy) points.set(spot.id, [Math.round(xy[0] * 10) / 10, Math.round(xy[1] * 10) / 10])
    }
    return { points, projection, height }
  }, [coast, state, spots, mapWidth])

  // Zoom and pan inside the current view: the visible window's top-left
  // (x, y) in map units and its zoom k. A new coast, state or map shape
  // starts back at the whole view.
  const viewKey = `${coast}|${state}|${height}`
  const [viewState, setViewState] = useState({ key: '', k: 1, x: 0, y: 0 })
  const view = viewState.key === viewKey ? viewState : { key: viewKey, k: 1, x: 0, y: 0 }
  const viewW = WIDTH / view.k
  const viewH = height / view.k
  function setView(k: number, x: number, y: number) {
    const nextK = Math.min(MAX_ZOOM, Math.max(1, k))
    const w = WIDTH / nextK
    const h = height / nextK
    setViewState({
      key: viewKey,
      k: nextK,
      x: Math.min(WIDTH - w, Math.max(0, x)),
      y: Math.min(height - h, Math.max(0, y)),
    })
  }
  /** Zoom by `factor`, keeping the map point (px, py) where it is. */
  function zoomAt(factor: number, px = view.x + viewW / 2, py = view.y + viewH / 2) {
    const nextK = Math.min(MAX_ZOOM, Math.max(1, view.k * factor))
    const ratio = view.k / nextK
    setView(nextK, px - (px - view.x) * ratio, py - (py - view.y) * ratio)
  }
  /** Keyboard, with focus anywhere in the map: arrows pan a quarter of
   * the view, + and - zoom, 0 shows the whole view. */
  function onMapKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const step = 0.25
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const move = moves[event.key]
    if (move) {
      if (view.k <= 1) return // nothing to pan: let the page scroll
      setView(view.k, view.x + move[0] * viewW, view.y + move[1] * viewH)
    } else if (event.key === '+' || event.key === '=') {
      zoomAt(2)
    } else if (event.key === '-' || event.key === '_') {
      zoomAt(0.5)
    } else if (event.key === '0') {
      setView(1, 0, 0)
    } else {
      return
    }
    event.preventDefault()
  }
  // Coastline detail to match the zoom (thinned less as it grows).
  const detail = view.k >= 4 ? 4 : view.k >= 2 ? 2 : 1
  const path = useMemo(() => geoPath(thinned(projection, 1 / detail)).digits(1), [projection, detail])
  /** A map point as a percentage of the visible window, for the overlay. */
  const toPercent = (xy: [number, number]): [number, number] => [
    ((xy[0] - view.x) / viewW) * 100,
    ((xy[1] - view.y) / viewH) * 100,
  ]
  const inWindow = (xy: [number, number]) => {
    const [left, top] = toPercent(xy)
    return left >= 0 && left <= 100 && top >= 0 && top <= 100
  }

  // The zoom controls sit in whichever corner of the whole view has the
  // fewest dots (top right first), from the whole view's layout so
  // panning never moves them.
  const corner = ((): Corner => {
    if (!mapWidth) return 'tr'
    const unit = WIDTH / mapWidth
    const [w, h] = [CONTROLS_PX[0] * unit, CONTROLS_PX[1] * unit]
    const count = (c: Corner) =>
      visible.filter((spot) => {
        const xy = points.get(spot.id)
        if (!xy) return false
        const inX = c[1] === 'r' ? xy[0] > WIDTH - w : xy[0] < w
        const inY = c[0] === 't' ? xy[1] < h : xy[1] > height - h
        return inX && inY
      }).length
    return (['tr', 'br', 'tl', 'bl'] as Corner[]).reduce((best, c) => (count(c) < count(best) ? c : best))
  })()

  // Drag to pan (once zoomed in), pinch to zoom: pointer positions by id.
  const overlay = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ moved: boolean; suppressClick: boolean }>({ moved: false, suppressClick: false })
  /** Screen coordinates to map units. */
  function toMap(clientX: number, clientY: number): [number, number] {
    const box = overlay.current!.getBoundingClientRect()
    return [view.x + ((clientX - box.left) / box.width) * viewW, view.y + ((clientY - box.top) / box.height) * viewH]
  }
  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.current.size === 1) gesture.current.moved = false
  }
  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const last = pointers.current.get(event.pointerId)
    if (!last) return
    const box = overlay.current!.getBoundingClientRect()
    if (pointers.current.size === 2) {
      // Pinch: zoom by the change in finger spread, about their midpoint.
      const [a, b] = [...pointers.current.entries()]
      const other = a[0] === event.pointerId ? b[1] : a[1]
      const before = Math.hypot(last.x - other.x, last.y - other.y)
      const after = Math.hypot(event.clientX - other.x, event.clientY - other.y)
      if (before > 0) {
        const [mx, my] = toMap((event.clientX + other.x) / 2, (event.clientY + other.y) / 2)
        zoomAt(after / before, mx, my)
      }
      gesture.current.moved = true
    } else if (view.k > 1) {
      const dx = event.clientX - last.x
      const dy = event.clientY - last.y
      if (gesture.current.moved || Math.abs(dx) + Math.abs(dy) > 4) {
        if (!gesture.current.moved) event.currentTarget.setPointerCapture(event.pointerId)
        gesture.current.moved = true
        setView(view.k, view.x - (dx / box.width) * viewW, view.y - (dy / box.height) * viewH)
      } else {
        return // under the drag threshold: keep the start point
      }
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
  }
  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId)
    if (gesture.current.moved) gesture.current.suppressClick = true
  }
  // Ctrl/Cmd + wheel (and a trackpad pinch, which arrives as one) zooms;
  // a plain wheel still scrolls the page. A native listener, since React's
  // wheel events can't stop the page from zooming too.
  const zoomAtRef = useRef(zoomAt)
  const toMapRef = useRef(toMap)
  useEffect(() => {
    zoomAtRef.current = zoomAt
    toMapRef.current = toMap
  })
  useEffect(() => {
    const node = overlay.current
    if (!node) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const [mx, my] = toMapRef.current(event.clientX, event.clientY)
      zoomAtRef.current(Math.exp(-event.deltaY / 200), mx, my)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [])

  function movePin(next: { lat: number; lng: number } | null) {
    setPin(next)
    setPinStatus('idle')
    setPinError(null)
  }

  function pickCoast(key: string) {
    setCoast(key)
    setState(null)
    movePin(null)
  }

  async function fishAtPin() {
    if (!pin) return
    setPinStatus('resolving')
    setPinError(null)
    try {
      const response = await fetch('/api/locations/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat: pin.lat, lng: pin.lng }),
      })
      if (!response.ok) {
        setPinStatus('error')
        setPinError(
          response.status === 422
            ? 'No tide or buoy station is close enough to your pin for a forecast. Move it nearer the water, or pick one of the spots above.'
            : 'Couldn’t set up a forecast for your pin right now. Try again, or pick one of the spots above.',
        )
        return
      }
      const resolved = (await response.json()) as ResolvedLocation
      const spot = { id: resolved.id, name: localizeText(resolved.name, units), state: resolved.state, lat: resolved.lat, lng: resolved.lng }
      setCustom(spot)
      setPinStatus('idle')
      pick(spot)
    } catch {
      setPinStatus('error')
      setPinError('Couldn’t set up a forecast for your pin right now. Try again, or pick one of the spots above.')
    }
  }

  function pick(spot: MapSpot) {
    setZoomedFor(spot.id)
    onSelect(spot)
  }

  function dropPin(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    setHovered(null)
    // A near miss on a dot picks the dot: they're small, and on a phone
    // a pin you didn't mean to drop is just in the way.
    const box = event.currentTarget.getBoundingClientRect()
    let closest: { spot: MapSpot; px: number } | null = null
    for (const spot of visible) {
      const xy = points.get(spot.id)
      if (!xy || !inWindow(xy) || grouped.has(spot.id)) continue
      const [left, top] = toPercent(xy)
      const px = Math.hypot(box.left + (left / 100) * box.width - event.clientX, box.top + (top / 100) * box.height - event.clientY)
      if (!closest || px < closest.px) closest = { spot, px }
    }
    if (closest && closest.px <= SNAP_PX) {
      pick(closest.spot)
      return
    }
    const lngLat = projection.invert?.(toMap(event.clientX, event.clientY))
    const next = lngLat ? { lng: lngLat[0], lat: lngLat[1] } : null
    // Far out to sea (or off the map's projection) a pin has nothing near
    // it worth listing, and can't even be drawn: say so instead.
    const far = !next || spots.every((spot) => milesBetween(next, spot) > FAR_MILES)
    movePin(far ? null : next)
    setTooFar(far)
  }

  const nearest = pin
    ? spots
        .map((spot) => ({ spot, miles: milesBetween(pin, spot) }))
        .sort((a, b) => a.miles - b.miles)
        .slice(0, NEAREST)
    : []
  const pinXY = pin ? projection([pin.lng, pin.lat]) : null

  const selected =
    spots.find((spot) => spot.id === selectedId) ?? (custom?.id === selectedId ? custom : null)
  // Zoomed in far enough to tell spots apart: name them on the map.
  // Zooming in names the spots too, once few enough are in the window.
  const inWindowSpots = visible.filter((spot) => {
    const xy = points.get(spot.id)
    return xy && inWindow(xy)
  })
  // Crowded dots (mostly the whole-country view on a phone) join a
  // numbered group; tapping one zooms in until they come apart. The
  // selected spot always stays its own dot. A state's few dots never group.
  const scale = (mapWidth || WIDTH) / viewW
  const groups: { key: string; spots: MapSpot[]; xy: [number, number] }[] = []
  const grouped = new Set<string>()
  if (!state && mapWidth > 0) {
    const loose = inWindowSpots.filter((spot) => spot.id !== selectedId)
    for (const spot of loose) {
      if (grouped.has(spot.id)) continue
      const [x, y] = points.get(spot.id)!
      const near = loose.filter((other) => {
        if (grouped.has(other.id)) return false
        const [ox, oy] = points.get(other.id)!
        return Math.hypot(ox - x, oy - y) * scale < GROUP_PX
      })
      if (near.length < 2) continue
      for (const member of near) grouped.add(member.id)
      const xs = near.map((member) => points.get(member.id)!)
      groups.push({
        key: near.map((member) => member.id).join('|'),
        spots: near,
        xy: [xs.reduce((a, p) => a + p[0], 0) / xs.length, xs.reduce((a, p) => a + p[1], 0) / xs.length],
      })
    }
  }
  // Groups whose circles would touch merge, so no two counts overlap.
  for (let merged = true; merged; ) {
    merged = false
    outer: for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const [a, b] = [groups[i], groups[j]]
        if (Math.hypot(a.xy[0] - b.xy[0], a.xy[1] - b.xy[1]) * scale >= 24) continue
        const all = [...a.spots, ...b.spots]
        const xs = all.map((member) => points.get(member.id)!)
        groups[i] = {
          key: all.map((member) => member.id).join('|'),
          spots: all,
          xy: [xs.reduce((t, p) => t + p[0], 0) / xs.length, xs.reduce((t, p) => t + p[1], 0) / xs.length],
        }
        groups.splice(j, 1)
        merged = true
        break outer
      }
    }
  }
  const lone = inWindowSpots.filter((spot) => !grouped.has(spot.id))
  /** Zoom to a group: at least twice as close, and enough to fit it. */
  function openGroup(group: (typeof groups)[number]) {
    const xy = group.spots.map((spot) => points.get(spot.id)!)
    const spanX = Math.max(...xy.map((p) => p[0])) - Math.min(...xy.map((p) => p[0]))
    const spanY = Math.max(...xy.map((p) => p[1])) - Math.min(...xy.map((p) => p[1]))
    const fit = Math.min(WIDTH / (spanX * 3 + 1), height / (spanY * 3 + 1))
    const k = Math.min(MAX_ZOOM, Math.max(view.k * 2, Math.min(fit, view.k * 4)))
    setView(k, group.xy[0] - WIDTH / k / 2, group.xy[1] - height / k / 2)
  }
  const labels =
    (coast !== 'all' || view.k >= 3) && (state !== null || inWindowSpots.length <= 24)
      ? placeLabels(lone, (id) => {
          const xy = points.get(id)
          return xy ? [(toPercent(xy)[0] / 100) * mapWidth, (toPercent(xy)[1] / 100) * mapWidth * (height / WIDTH)] : null
        }, mapWidth)
      : new Map()
  const label = hovered ?? selected

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Zoom the map to a coast">
        {coasts.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={coast === c.key}
            onClick={() => pickCoast(c.key)}
            className={cx(
              'rounded-full border px-3 py-1 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
              coast === c.key
                ? 'border-primary bg-primary-tint text-primary'
                : 'border-border text-text-muted hover:border-primary hover:text-text',
            )}
          >
            {c.label}
          </button>
        ))}
        {/* The hint and the hovered spot's name share one grid cell, the
            hint kept (invisible) under the name: swapping them used to
            change the line's height, which moved the map between a tap's
            press and release and dropped a pin instead of picking the dot. */}
        <span className="ml-auto grid min-h-5 text-sm" aria-live="polite">
          <span className={cx('col-start-1 row-start-1 text-text-muted', label && 'invisible')} aria-hidden={label ? true : undefined}>
            Tap a dot or anywhere for the closest · pinch or + to zoom
          </span>
          {label && (
            <span className="col-start-1 row-start-1">
              <span className="font-semibold text-text">{label.name}</span>
              {label.state && <span className="text-text-muted">, {label.state}</span>}
            </span>
          )}
        </span>
      </div>

      {states.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Zoom to a state">
          <span className="text-xs text-text-muted">Zoom to:</span>
          {states.map((code) => (
            <button
              key={code}
              type="button"
              aria-pressed={state === code}
              onClick={() => setState(state === code ? null : code)}
              className={cx(
                'min-h-6 rounded-md border px-2 py-0.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                state === code
                  ? 'border-primary bg-primary-tint text-primary'
                  : 'border-border text-text-muted hover:border-primary hover:text-text',
              )}
            >
              {code}
            </button>
          ))}
        </div>
      )}

      <div
        ref={frame}
        tabIndex={0}
        role="group"
        aria-label="Spot map. Arrow keys move it, plus and minus zoom, 0 shows the whole view."
        onKeyDown={onMapKey}
        className="relative overflow-hidden rounded-md border border-border bg-water focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <svg
          viewBox={`${view.x} ${view.y} ${viewW} ${viewH}`}
          preserveAspectRatio="none"
          className="block h-auto w-full"
          style={{ aspectRatio: `${WIDTH} / ${height}` }}
        >
          <title>Map of Saltline&apos;s fishing spots</title>
          {/* Land is drawn in the browser, after load: ~250 KB of path
              data would otherwise sit in every setup/Find-a-spot page's
              HTML. The frame (viewBox) and the spot dots are there from
              the start, so nothing shifts when it appears. */}
          {drawLand && (
            <>
              <path d={path(LAND_FOR[coast] ?? STATES) ?? ''} className="fill-surface" />
              <path d={path(BORDERS) ?? ''} fill="none" strokeWidth={0.8} vectorEffect="non-scaling-stroke" className="stroke-border" />
            </>
          )}
          {spots.map((spot) => {
            const xy = points.get(spot.id)
            if (!xy || !visible.includes(spot) || grouped.has(spot.id)) return null
            const isSelected = spot.id === selectedId
            // Dots are a fixed size on screen (in px), whatever the map's
            // width or zoom: they were 3 px on a phone when sized in map units.
            const px = viewW / (mapWidth || WIDTH)
            const r = (coast === 'all' ? 4 : state ? 7 : 5.5) * px
            return (
              <g key={spot.id}>
                <circle
                  cx={xy[0]}
                  cy={xy[1]}
                  r={isSelected ? r + 2.5 * px : r}
                  strokeWidth={2 * px}
                  className={cx(
                    'pointer-events-none transition-[r]',
                    isSelected ? 'fill-accent stroke-white' : 'fill-primary stroke-surface',
                    hovered?.id === spot.id && !isSelected && 'fill-primary-hover',
                  )}
                />
              </g>
            )
          })}
          {groups.map((group) => {
            const px = viewW / (mapWidth || WIDTH)
            return (
              <g key={group.key} className="pointer-events-none">
                <circle cx={group.xy[0]} cy={group.xy[1]} r={9.5 * px} strokeWidth={2 * px} className="fill-primary stroke-surface" />
                <text
                  x={group.xy[0]}
                  y={group.xy[1]}
                  dy="0.35em"
                  textAnchor="middle"
                  fontSize={10.5 * px}
                  fontWeight={700}
                  className="fill-primary-contrast"
                >
                  {group.spots.length}
                </text>
              </g>
            )
          })}
          {pinXY && (
            <g className="pointer-events-none" transform={`translate(${pinXY[0]} ${pinXY[1]}) scale(${1 / view.k})`}>
              {/* A map pin whose point sits on the tapped spot. */}
              <path
                d="M0 0 C -4 -10 -14 -16 -14 -26 A 14 14 0 1 1 14 -26 C 14 -16 4 -10 0 0 Z"
                strokeWidth={2.5}
                className="fill-text stroke-surface"
              />
              <circle cy={-26} r={5} className="fill-surface" />
            </g>
          )}
        </svg>
        {/* Accessible hit targets, laid over the drawn dots: a box the
            map's own shape (its height follows the view), pulled up over it. */}
        <div
          ref={overlay}
          className={cx('relative', view.k > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair')}
          style={{
            marginTop: `-${(height / WIDTH) * 100}%`,
            paddingBottom: `${(height / WIDTH) * 100}%`,
            // Unzoomed, a one-finger swipe still scrolls the page; zoomed
            // in, it moves the map. Pinch always zooms the map.
            touchAction: view.k > 1 ? 'none' : 'pan-y',
          }}
          onClick={dropPin}
          onClickCapture={(event) => {
            // The click that ends a drag or pinch isn't a tap.
            if (gesture.current.suppressClick) {
              gesture.current.suppressClick = false
              event.stopPropagation()
              event.preventDefault()
            }
          }}
          onDoubleClick={(event) => {
            const [mx, my] = toMap(event.clientX, event.clientY)
            zoomAt(2, mx, my)
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onMouseLeave={() => setHovered(null)}
        >
          {spots.map((spot) => {
            const xy = points.get(spot.id)
            if (!xy || !visible.includes(spot) || !inWindow(xy) || grouped.has(spot.id)) return null
            const [left, top] = toPercent(xy)
            return (
              <button
                key={spot.id}
                type="button"
                aria-label={`${spot.name}, ${spot.state}`}
                aria-pressed={spot.id === selectedId}
                onClick={() => pick(spot)}
                onMouseEnter={() => setHovered(spot)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(spot)}
                onBlur={() => setHovered(null)}
                className="absolute h-7 w-7 cursor-pointer -translate-x-1/2 -translate-y-1/2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                style={{ left: `${left}%`, top: `${top}%` }}
              />
            )
          })}
          {groups.map((group) => {
            const [left, top] = toPercent(group.xy)
            const states = [...new Set(group.spots.map((spot) => spot.state))].join(', ')
            return (
              <button
                key={group.key}
                type="button"
                aria-label={`${group.spots.length} spots (${states}): zoom in`}
                onClick={() => openGroup(group)}
                className="absolute h-8 w-8 cursor-zoom-in -translate-x-1/2 -translate-y-1/2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                style={{ left: `${left}%`, top: `${top}%` }}
              />
            )
          })}
          {[...labels].map(([id, side]) => {
            const spot = visible.find((s) => s.id === id)
            const xy = points.get(id)
            if (!spot || !xy) return null
            return (
              <span
                key={id}
                aria-hidden="true"
                className={cx(
                  'pointer-events-none absolute -translate-y-1/2 whitespace-nowrap rounded bg-surface/85 px-1 text-[0.6875rem] font-semibold leading-4 text-text shadow-sm',
                  id === selectedId && 'text-accent',
                  side === 'left' ? '-translate-x-full' : '',
                )}
                style={{
                  left: `calc(${toPercent(xy)[0]}% ${side === 'left' ? '-' : '+'} 12px)`,
                  top: `${toPercent(xy)[1]}%`,
                }}
              >
                {shortName(spot.name)}
              </span>
            )
          })}
        </div>
        <div className={cx('absolute flex flex-col overflow-hidden rounded-md border border-border bg-surface shadow-card', CORNER_CLASS[corner])}>
          <button type="button" onClick={() => zoomAt(2)} disabled={view.k >= MAX_ZOOM} aria-label="Zoom in" className={ZOOM_BUTTON}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
          <button type="button" onClick={() => zoomAt(0.5)} disabled={view.k <= 1} aria-label="Zoom out" className={cx(ZOOM_BUTTON, 'border-t border-border')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M5 12h14" />
            </svg>
          </button>
          {view.k > 1 && (
            <button type="button" onClick={() => setView(1, 0, 0)} aria-label="Show the whole view" className={cx(ZOOM_BUTTON, 'border-t border-border')}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {tooFar && !pin && (
        <p className="text-sm text-text-muted" role="status">
          That&apos;s far from any spot. Tap nearer the coast, or zoom in first.
        </p>
      )}

      {nearest.length > 0 && (
        <div className="flex flex-col gap-2" aria-live="polite">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-semibold text-text">The 3 closest spots to your pin</h3>
            <button
              type="button"
              onClick={() => movePin(null)}
              className="text-xs font-semibold text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              Clear pin
            </button>
          </div>
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {nearest.map(({ spot, miles }) => (
              <li key={spot.id}>
                <button
                  type="button"
                  aria-pressed={spot.id === selectedId}
                  onClick={() => pick(spot)}
                  onMouseEnter={() => setHovered(spot)}
                  onMouseLeave={() => setHovered(null)}
                  className={cx(
                    'flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                    spot.id === selectedId
                      ? 'border-accent bg-surface-raised'
                      : 'border-border bg-surface hover:border-primary',
                  )}
                >
                  <span className="min-w-0">
                    <span className="font-semibold text-text">{spot.name}</span>
                    <span className="text-text-muted">, {spot.state}</span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-text-muted">
                    {distance(miles, units)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              onClick={() => void fishAtPin()}
              disabled={pinStatus === 'resolving'}
              aria-pressed={!!custom && custom.id === selectedId}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-semibold text-text hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-60"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
                <circle cx="12" cy="9.5" r="2.5" />
              </svg>
              {pinStatus === 'resolving'
                ? 'Finding the nearest stations…'
                : custom && custom.id === selectedId
                  ? `Using your pin: ${custom.name}`
                  : 'Fish right at my pin'}
            </button>
            <span className="text-xs text-text-muted">
              Uses the NOAA tide and buoy stations nearest your pin.
            </span>
          </div>
          {pinError && (
            <p role="alert" className="text-sm text-danger-text">
              {pinError}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** "Outer Banks (Nags Head)" -> "Outer Banks", "Destin / Fort Walton
 * Beach" -> "Destin": the first name is enough on the map. */
function shortName(name: string): string {
  return name.split(/\s*[/(]/)[0].trim()
}

/** The coast's states in order along it: by average latitude, north
 * first, or for the Gulf by average longitude, east first. */
function statesAlong(spots: MapSpot[], westward: boolean): string[] {
  const where = new Map<string, number[]>()
  for (const spot of spots) {
    where.set(spot.state, [...(where.get(spot.state) ?? []), westward ? spot.lng : spot.lat])
  }
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
  return [...where.keys()].sort((a, b) => mean(where.get(b)!) - mean(where.get(a)!))
}

/**
 * Which side of its dot each spot's name goes on, skipping names that
 * would overlap one already placed (the dot is still there to tap). The
 * name goes inland first -- left of dots on the right half of the map --
 * so it covers land, not the water around the next spot.
 */
function placeLabels(
  spots: MapSpot[],
  /** A spot's on-screen position in px within the map. */
  screen: (id: string) => [number, number] | null,
  width: number,
): Map<string, 'left' | 'right'> {
  const placed = new Map<string, 'left' | 'right'>()
  if (width === 0) return placed
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = []
  const ordered = [...spots].sort((a, b) => (screen(a.id)?.[1] ?? 0) - (screen(b.id)?.[1] ?? 0))
  for (const spot of ordered) {
    const xy = screen(spot.id)
    if (!xy) continue
    const [x, y] = xy
    const w = shortName(spot.name).length * 6.4 + 10
    const sides: ('left' | 'right')[] = x > width / 2 ? ['left', 'right'] : ['right', 'left']
    for (const side of sides) {
      const x0 = side === 'left' ? x - 12 - w : x + 12
      const box = { x0, x1: x0 + w, y0: y - 9, y1: y + 9 }
      const fits = box.x0 >= 2 && box.x1 <= width - 2
      const clear = boxes.every((o) => box.x1 < o.x0 || box.x0 > o.x1 || box.y1 < o.y0 || box.y0 > o.y1)
      if (fits && clear) {
        boxes.push(box)
        placed.set(spot.id, side)
        break
      }
    }
  }
  return placed
}

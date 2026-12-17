import { Line } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { BufferGeometry, Float32BufferAttribute, type LineBasicMaterial, type Vector3 } from 'three'
import { loadBorders, type BorderLinesData } from '../geo/borders'
import { MAX_CAMERA_DISTANCE } from './constants'
import { lonLatToVector3 } from './coords3d'
import { prefersSmallTextures } from './textures'

/** Between the lat/lon grid (1.001) and the country paint overlay (1.002). */
const BORDER_CORE_RADIUS = 1.0016
const BORDER_HALO_SCALE = 1.00135 / BORDER_CORE_RADIUS
/** Longer stretches are split, so a straight border follows the curve of the globe. */
const MAX_STEP_DEG = 1.5

/**
 * Dual-layer cased country borders on the globe:
 * - A subtle dark slate underlay casing guarantees legibility over snow, ice, and bright deserts.
 * - A crisp pale core hairline stays sharp over oceans, forests, and Night Earth.
 * Opacity gently adapts to camera zoom so dense regions stay uncluttered from orbit and crisp up close.
 */
export function BorderLines({ night = false }: { night?: boolean }) {
  const invalidate = useThree((state) => state.invalidate)
  const maxTextureSize = useThree((state) => state.gl.capabilities.maxTextureSize)
  const [data, setData] = useState<BorderLinesData | null>(null)
  const haloRef = useRef<ComponentRef<typeof Line>>(null)
  const coreMatRef = useRef<LineBasicMaterial>(null)
  // Fat-line instanced quads (Line2) add ~27k triangles per frame; skip on phones, small GPUs,
  // and software WebGL where the crisp core hairline alone is much smoother.
  const showHalo = useMemo(() => !prefersSmallTextures(maxTextureSize), [maxTextureSize])

  useEffect(() => {
    let cancelled = false
    loadBorders()
      .then((loaded) => {
        if (cancelled) return
        setData(loaded)
        invalidate()
      })
      // Borders are an extra: without them the game still plays.
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [invalidate])

  const points = useMemo(() => (data ? segmentPoints(data) : null), [data])
  const coreGeometry = useMemo(() => (points ? pointsToGeometry(points) : null), [points])
  useEffect(() => () => coreGeometry?.dispose(), [coreGeometry])

  useFrame(({ camera }) => {
    const zoom = Math.min(
      1,
      Math.max(0, (camera.position.length() - 1) / (MAX_CAMERA_DISTANCE - 1)),
    )
    // Close-up (zoom -> 0) gets crisp contrast; full-globe overview (zoom -> 1) softens slightly.
    const closeup = 1 - zoom
    if (haloRef.current) {
      haloRef.current.material.opacity = night ? 0.34 + 0.18 * closeup : 0.44 + 0.2 * closeup
    }
    if (coreMatRef.current) {
      coreMatRef.current.opacity = night ? 0.52 + 0.2 * closeup : 0.74 + 0.16 * closeup
    }
  })

  if (!points || !coreGeometry) return null

  return (
    <group>
      {showHalo && (
        <group scale={BORDER_HALO_SCALE}>
          <Line
            ref={haloRef}
            segments
            points={points}
            color="#050914"
            lineWidth={night ? 2.1 : 2.6}
            transparent
            opacity={night ? 0.4 : 0.52}
            depthWrite={false}
            raycast={() => null}
          />
        </group>
      )}
      <lineSegments geometry={coreGeometry} raycast={() => null}>
        <lineBasicMaterial
          ref={coreMatRef}
          color={night ? '#93b8ff' : '#e2edf8'}
          transparent
          opacity={night ? 0.58 : 0.8}
          depthWrite={false}
        />
      </lineSegments>
    </group>
  )
}

function pointsToGeometry(points: Vector3[]): BufferGeometry {
  const positions = new Float32Array(points.length * 3)
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    positions[i * 3] = p.x
    positions[i * 3 + 1] = p.y
    positions[i * 3 + 2] = p.z
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3))
}

/** Start and end of every little segment of every border line, as pairs of points. */
function segmentPoints(lines: BorderLinesData): Vector3[] {
  const points: Vector3[] = []
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [lon0, lat0] = line[i - 1]
      const [lon1, lat1] = line[i]
      // A jump across the antimeridian would draw a line straight through the globe.
      if (Math.abs(lon1 - lon0) > 180) continue
      const steps = Math.max(
        1,
        Math.ceil(Math.max(Math.abs(lon1 - lon0), Math.abs(lat1 - lat0)) / MAX_STEP_DEG),
      )
      for (let s = 0; s < steps; s++) {
        const a = s / steps
        const b = (s + 1) / steps
        points.push(
          lonLatToVector3([lon0 + (lon1 - lon0) * a, lat0 + (lat1 - lat0) * a], BORDER_CORE_RADIUS),
          lonLatToVector3([lon0 + (lon1 - lon0) * b, lat0 + (lat1 - lat0) * b], BORDER_CORE_RADIUS),
        )
      }
    }
  }
  return points
}

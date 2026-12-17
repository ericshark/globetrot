import { useEffect, useRef, useState } from 'react'
import { play } from '../audio/sound'

interface CountdownOptions {
  /** Epoch ms when time runs out. */
  deadline: number
  /** When the clock was stopped, if it is stopped. */
  pausedAt: number | null
  /** Seconds left at which time is running low. */
  warnFrom: number
  /** Tick audibly each second once time is low. */
  tick: boolean
  /**
   * Called on every animation frame with remaining ms so visual bars/rings can animate smoothly
   * via DOM refs without triggering 60 fps React re-renders.
   */
  onFrame?: (leftMs: number) => void
}

/**
 * Time left before a deadline. Updates visual progress at 60 fps via `onFrame` while only
 * re-rendering React when the whole-second readout changes (1 Hz).
 */
export function useCountdown({ deadline, pausedAt, warnFrom, tick, onFrame }: CountdownOptions) {
  const leftAt = (at: number) => Math.max(0, deadline - at)
  const [seconds, setSeconds] = useState(() => Math.ceil(leftAt(pausedAt ?? Date.now()) / 1000))
  const tickRef = useRef(tick)
  const onFrameRef = useRef(onFrame)
  useEffect(() => {
    tickRef.current = tick
    onFrameRef.current = onFrame
  })

  useEffect(() => {
    const apply = (at: number) => {
      const left = Math.max(0, deadline - at)
      onFrameRef.current?.(left)
      const nextSeconds = Math.ceil(left / 1000)
      setSeconds((prev) => (prev === nextSeconds ? prev : nextSeconds))
      return left
    }
    if (pausedAt !== null) {
      apply(pausedAt)
      return
    }
    let frame = 0
    const step = () => {
      const left = apply(Date.now())
      if (left > 0) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [deadline, pausedAt])

  const low = seconds <= warnFrom
  useEffect(() => {
    if (tickRef.current && low && seconds > 0 && pausedAt === null) play('tick')
  }, [seconds, low, pausedAt])

  return { seconds, low }
}

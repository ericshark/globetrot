import { useRef } from 'react'
import { useCountdown } from './useCountdown'

interface TimerProps {
  /** Epoch ms when time runs out. */
  deadline: number
  totalMs: number
  /** When the clock was stopped, if it is stopped. */
  pausedAt?: number | null
  /** Seconds left at which the timer turns red (and ticks, if ticking). */
  warnFrom?: number
  tick?: boolean
}

/** A draining bar plus the seconds left, for timed rounds. */
export function TimerBar({
  deadline,
  totalMs,
  pausedAt = null,
  warnFrom = 5,
  tick = false,
}: TimerProps) {
  const barRef = useRef<HTMLSpanElement>(null)
  const { seconds, low } = useCountdown({
    deadline,
    pausedAt,
    warnFrom,
    tick,
    onFrame: (left) => {
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, left / totalMs))})`
      }
    },
  })
  return (
    <div className={`timer${low ? ' timer--low' : ''}`} role="timer" aria-live="off">
      <div className="timer__bar">
        <span ref={barRef} />
      </div>
      <span className="timer__seconds">{seconds}s</span>
      <LowTimeNotice low={low} seconds={warnFrom} />
    </div>
  )
}

/**
 * Said once to screen readers when the clock gets low. The timer itself is not read out every
 * second, which would drown everything else.
 */
function LowTimeNotice({ low, seconds }: { low: boolean; seconds: number }) {
  return (
    <span className="sr-only" role="status">
      {low ? `${seconds} seconds left` : ''}
    </span>
  )
}

const RING_RADIUS = 20
const RING_LENGTH = 2 * Math.PI * RING_RADIUS

/** A draining ring around the seconds left, for a clock that runs the whole game. */
export function TimerRing({
  deadline,
  totalMs,
  pausedAt = null,
  warnFrom = 10,
  tick = false,
}: TimerProps) {
  const ringRef = useRef<SVGCircleElement>(null)
  const { seconds, low } = useCountdown({
    deadline,
    pausedAt,
    warnFrom,
    tick,
    onFrame: (left) => {
      if (ringRef.current) {
        const share = Math.min(1, Math.max(0, left / totalMs))
        ringRef.current.style.strokeDashoffset = String(RING_LENGTH * (1 - share))
      }
    },
  })
  return (
    <div
      className={`timer-ring${low ? ' timer--low' : ''}`}
      role="timer"
      aria-live="off"
      aria-label={`${seconds} seconds left`}
    >
      <LowTimeNotice low={low} seconds={warnFrom} />
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle className="timer-ring__track" cx="24" cy="24" r={RING_RADIUS} />
        <circle
          ref={ringRef}
          className="timer-ring__fill"
          cx="24"
          cy="24"
          r={RING_RADIUS}
          strokeDasharray={RING_LENGTH}
        />
      </svg>
      <span className="timer-ring__seconds">{seconds}</span>
    </div>
  )
}

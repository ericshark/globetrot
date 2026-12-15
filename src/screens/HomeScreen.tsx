import { useState, type CSSProperties } from 'react'
import { play } from '../audio/sound'
import { useApp } from '../app/AppContext'
import { MODES, type ModeInfo } from '../app/modes'
import { todayKey } from '../app/today'
import { TOUR_KEY } from '../game/modes/tutorial'
import { dailyNumber, dailyStreak } from '../game/profile/daily'
import { nextGoal } from '../game/profile/goals'
import { countDueReviews, worldKnowledge } from '../game/profile/review'
import { Icon } from '../ui/Icon'
import { SidePanel } from '../ui/SidePanel'
import { formatNumber } from './format'

export function HomeScreen() {
  const { navigate, profile, preferences } = useApp()

  const showTour = profile.history.length === 0 && !preferences.seenIntros.includes(TOUR_KEY)
  const accessibleModes = MODES.filter((m) => m.category === 'accessible')
  const challengeModes = MODES.filter((m) => m.category === 'challenge')
  const battleMode = MODES.find((m) => m.key === 'battle')!

  const openMode = (mode: ModeInfo) => {
    play('uiSelect')
    navigate({ name: 'setup', mode: mode.key })
  }

  return (
    <SidePanel
      title="Globetrot"
      subtitle="Locate, learn, and compete across a live 3D Earth."
      className="home-panel"
    >
      {showTour ? <TourBanner /> : <NextGoalStrip />}

      <section className="home-section" aria-labelledby="home-featured">
        <h2 className="home-section__title" id="home-featured">
          Start playing
        </h2>
        <div className="home-list">
          {accessibleModes.map((mode, idx) => (
            <ModeRow
              key={mode.key}
              mode={mode}
              featured={idx === 0}
              onOpen={() => openMode(mode)}
            />
          ))}
        </div>
      </section>

      <section className="home-section" aria-labelledby="home-today">
        <h2 className="home-section__title" id="home-today">
          Daily &amp; Learning
        </h2>
        <div className="home-list">
          <DailyRow />
          <LearnRow />
          <button
            type="button"
            className="hud-row hud-row--compact"
            onClick={() => {
              play('uiSelect')
              navigate({ name: 'atlas' })
            }}
          >
            <span className="hud-row__icon hud-row__icon--info">
              <Icon name="borders" size={16} />
            </span>
            <span className="hud-row__text">
              <span className="hud-row__title">Explore the Atlas</span>
              <span className="hud-row__desc">Browse countries, capitals &amp; major cities</span>
            </span>
            <Icon name="chevronRight" size={14} />
          </button>
        </div>
      </section>

      <section className="home-section" aria-labelledby="home-challenges">
        <h2 className="home-section__title" id="home-challenges">
          Speed &amp; Strategy
        </h2>
        <div className="home-list">
          {challengeModes.map((mode) => (
            <ModeRow key={mode.key} mode={mode} onOpen={() => openMode(mode)} />
          ))}
        </div>
      </section>

      <section className="home-section" aria-labelledby="home-compete">
        <h2 className="home-section__title" id="home-compete">
          Compete
        </h2>
        <div className="home-list">
          <ModeRow mode={battleMode} onOpen={() => openMode(battleMode)} />
          <div className="home-split">
            <button
              type="button"
              className="hud-row hud-row--compact"
              onClick={() => {
                play('uiSelect')
                navigate({ name: 'online' })
              }}
            >
              <span className="hud-row__icon">
                <Icon name="users" size={15} />
              </span>
              <span className="hud-row__text">
                <span className="hud-row__title">Play online</span>
                <span className="hud-row__desc">Rooms &amp; Quick Duel</span>
              </span>
            </button>
            <button
              type="button"
              className="hud-row hud-row--compact"
              onClick={() => {
                play('uiSelect')
                navigate({ name: 'leaderboards' })
              }}
            >
              <span className="hud-row__icon">
                <Icon name="trophy" size={15} />
              </span>
              <span className="hud-row__text">
                <span className="hud-row__title">Leaderboards</span>
                <span className="hud-row__desc">Daily &amp; Duel ladder</span>
              </span>
            </button>
          </div>
        </div>
      </section>

      <p className="home__legal">
        NASA Blue &amp; Black Marble · Natural Earth · <a href="#/privacy">Privacy</a> ·{' '}
        <a href="#/credits">Credits</a>
      </p>
    </SidePanel>
  )
}

function ModeRow({
  mode,
  featured = false,
  onOpen,
}: {
  mode: ModeInfo
  featured?: boolean
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      className={`hud-row${featured ? ' hud-row--featured' : ''}`}
      style={{ '--row-accent': mode.accent } as CSSProperties}
      onClick={onOpen}
    >
      <span className="hud-row__icon">
        <Icon name={mode.icon} size={featured ? 18 : 16} />
      </span>
      <span className="hud-row__text">
        <span className="hud-row__title">
          {mode.title}
          <span className="hud-badge">{mode.badge}</span>
        </span>
        <span className="hud-row__desc">{mode.tagline}</span>
      </span>
      <span className="hud-row__meta">{mode.duration}</span>
      <Icon name="chevronRight" size={14} />
    </button>
  )
}

function DailyRow() {
  const { navigate, profile } = useApp()
  const [now] = useState(() => Date.now())
  const dateKey = todayKey(now)
  const today = profile.daily[dateKey] ?? {}
  const done = [today.five, today.mystery, today.route].filter(Boolean).length
  const streak = dailyStreak(profile, now)

  return (
    <button
      type="button"
      className="hud-row hud-row--accent"
      onClick={() => {
        play('uiSelect')
        navigate({ name: 'daily' })
      }}
    >
      <span className="hud-row__icon hud-row__icon--accent">
        <Icon name="calendar" size={16} />
      </span>
      <span className="hud-row__text">
        <span className="hud-row__title">
          Daily World #{dailyNumber(dateKey)}
          {streak > 0 && (
            <span className="hud-badge hud-badge--accent" aria-label={`${streak}-day streak`}>
              {streak}d streak
            </span>
          )}
        </span>
        <span className="hud-row__desc">
          {done === 3
            ? 'All 3 puzzles complete today'
            : today.five
              ? `${done} of 3 complete · bonus puzzles open`
              : 'Today’s 5-round challenge is ready'}
        </span>
      </span>
      <Icon name="chevronRight" size={14} />
    </button>
  )
}

function LearnRow() {
  const { navigate, profile, geo } = useApp()
  const [now] = useState(() => Date.now())
  const due = countDueReviews(profile, now)
  const started =
    Object.keys(profile.countries).length > 0 || Object.keys(profile.places).length > 0

  return (
    <button
      type="button"
      className="hud-row"
      onClick={() => {
        play('uiSelect')
        navigate({ name: 'learn' })
      }}
    >
      <span className="hud-row__icon hud-row__icon--info">
        <Icon name="book" size={16} />
      </span>
      <span className="hud-row__text">
        <span className="hud-row__title">
          {started ? 'Continue learning' : 'Learn the world'}
          {due > 0 && <span className="hud-badge hud-badge--info">{due} due</span>}
        </span>
        <span className="hud-row__desc">
          {due > 0
            ? `${due} ${due === 1 ? 'review' : 'reviews'} due`
            : started
              ? `${Math.round(worldKnowledge(profile.countries, geo.playableIds) * 100)}% world knowledge · next lesson ready`
              : 'Guided lessons & reviews that make it stick'}
        </span>
      </span>
      <Icon name="chevronRight" size={14} />
    </button>
  )
}

function NextGoalStrip() {
  const { navigate, profile, geo } = useApp()
  const goal = nextGoal(profile, geo)
  const text =
    goal.kind === 'region'
      ? `Find ${goal.left} more ${goal.left === 1 ? 'country' : 'countries'} to complete ${goal.region}`
      : goal.kind === 'rank'
        ? `Master ${goal.left} more ${goal.left === 1 ? 'country' : 'countries'} to reach ${goal.title}`
        : `${formatNumber(goal.xpLeft)} XP to level ${goal.level}`
  return (
    <button
      type="button"
      className="goal-strip"
      onClick={() => {
        play('uiClick')
        navigate({ name: 'passport' })
      }}
    >
      <Icon name="star" size={14} />
      <span className="goal-strip__text">
        <strong>Next goal:</strong> {text}
      </span>
    </button>
  )
}

function TourBanner() {
  const { navigate, preferences, setPreferences } = useApp()
  return (
    <div className="goal-strip goal-strip--tour">
      <Icon name="compass" size={14} />
      <button
        type="button"
        className="goal-strip__btn"
        onClick={() => {
          play('uiSelect')
          navigate({ name: 'tour' })
        }}
      >
        <strong>New here?</strong> Take the one-minute guided tour
      </button>
      <button
        type="button"
        className="icon-button icon-button--sm"
        aria-label="Dismiss tour"
        onClick={() => {
          play('uiClick')
          setPreferences({ seenIntros: [...preferences.seenIntros, TOUR_KEY] })
        }}
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  )
}

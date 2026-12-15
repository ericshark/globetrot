import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { play } from '../audio/sound'
import { useApp } from '../app/AppContext'
import { MODES } from '../app/modes'
import type { ModeKey, Route } from '../app/router'
import { msUntilTomorrow, todayKey } from '../app/today'
import { dailyStreak } from '../game/profile/daily'
import { countByMastery } from '../game/profile/mastery'
import { countDueReviews } from '../game/profile/review'
import { levelForXp } from '../game/profile/xp'
import { Icon, type IconName } from './Icon'

type CategoryKey = 'play' | 'daily' | 'learn' | 'compete'

function activeCategoryOf(route: Route): CategoryKey | 'passport' | 'settings' | 'home' | null {
  switch (route.name) {
    case 'home':
      return 'home'
    case 'setup':
    case 'play':
      return route.mode === 'battle' ? 'compete' : 'play'
    case 'daily':
    case 'daily-play':
      return 'daily'
    case 'learn':
    case 'learn-play':
    case 'atlas':
    case 'tour':
      return 'learn'
    case 'online':
    case 'room':
    case 'leaderboards':
      return 'compete'
    case 'passport':
      return 'passport'
    case 'settings':
    case 'privacy':
    case 'credits':
      return 'settings'
    default:
      return null
  }
}

interface DropdownItem {
  label: string
  description: string
  badge?: string
  icon: IconName
  active?: boolean
  to: Route
}

interface DropdownGroup {
  heading?: string
  items: DropdownItem[]
}

export function TopNav({ route }: { route: Route }) {
  const { navigate, profile, geo } = useApp()
  const [openMenu, setOpenMenu] = useState<CategoryKey | null>(null)
  const [pinnedMenu, setPinnedMenu] = useState<CategoryKey | null>(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  const closeTimer = useRef<number | null>(null)
  const navRef = useRef<HTMLElement>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    let timer: number
    const refresh = () => {
      window.clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const dayMs = 86_400_000
      const untilUtcMidnight = dayMs - (time % dayMs)
      timer = window.setTimeout(refresh, Math.min(msUntilTomorrow(time), untilUtcMidnight))
    }
    const onVisibilityChange = () => {
      if (!document.hidden) refresh()
    }

    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  const active = activeCategoryOf(route)
  const counts = countByMastery(profile, geo.playableIds)
  const found = counts.found + counts.mastered
  const level = levelForXp(profile.xp)
  const dueReviews = countDueReviews(profile, now)
  const dateKey = todayKey(now)
  const today = profile.daily[dateKey] ?? {}
  const streak = dailyStreak(profile, now)

  const clearTimer = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }, [])

  const closeAll = useCallback(() => {
    clearTimer()
    setOpenMenu(null)
    setPinnedMenu(null)
    setMobileOpen(false)
  }, [clearTimer])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAll()
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element) || !navRef.current?.contains(target)) {
        closeAll()
      } else if (!target.closest('.topnav__group')) {
        clearTimer()
        setOpenMenu(null)
        setPinnedMenu(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointerDown)
    return () => {
      clearTimer()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDown)
    }
  }, [clearTimer, closeAll])

  const go = useCallback(
    (next: Route) => {
      play('uiSelect')
      closeAll()
      navigate(next)
    },
    [closeAll, navigate],
  )

  const isMode = (key: ModeKey) =>
    (route.name === 'setup' || route.name === 'play') && route.mode === key

  const accessibleModes = MODES.filter((m) => m.category === 'accessible')
  const challengeModes = MODES.filter((m) => m.category === 'challenge')
  const battleMode = MODES.find((m) => m.key === 'battle')!

  const menus: Record<CategoryKey, { label: string; groups: DropdownGroup[] }> = {
    play: {
      label: 'Play',
      groups: [
        {
          heading: 'Popular & Accessible',
          items: accessibleModes.map((m) => ({
            label: m.title,
            description: m.tagline,
            badge: m.badge,
            icon: m.icon,
            active: isMode(m.key),
            to: { name: 'setup', mode: m.key },
          })),
        },
        {
          heading: 'Speed & Strategy',
          items: challengeModes.map((m) => ({
            label: m.title,
            description: m.tagline,
            badge: m.badge,
            icon: m.icon,
            active: isMode(m.key),
            to: { name: 'setup', mode: m.key },
          })),
        },
      ],
    },
    daily: {
      label: 'Daily',
      groups: [
        {
          items: [
            {
              label: 'Daily Hub',
              description:
                streak > 0
                  ? `${streak}-day streak · weekly goals & calendar`
                  : 'Today’s puzzles & weekly goals',
              badge: streak > 0 ? `${streak}d` : undefined,
              icon: 'calendar',
              active: route.name === 'daily',
              to: { name: 'daily' },
            },
            {
              label: 'Daily Five',
              description: today.five ? 'Completed today' : 'Five mixed geography rounds',
              badge: today.five ? 'Done' : 'Main',
              icon: 'star',
              to: { name: 'daily-play', puzzle: 'five' },
            },
            {
              label: 'Daily Mystery',
              description: today.mystery ? 'Completed today' : 'Find today’s hidden country',
              badge: today.mystery ? 'Done' : undefined,
              icon: 'search',
              to: { name: 'daily-play', puzzle: 'mystery' },
            },
            {
              label: 'Daily Route',
              description: today.route ? 'Completed today' : 'Cross the globe on today’s route',
              badge: today.route ? 'Done' : undefined,
              icon: 'compass',
              to: { name: 'daily-play', puzzle: 'route' },
            },
          ],
        },
      ],
    },
    learn: {
      label: 'Learn',
      groups: [
        {
          items: [
            {
              label: 'Guided Lessons',
              description:
                dueReviews > 0
                  ? `${dueReviews} ${dueReviews === 1 ? 'review' : 'reviews'} due · countries, cities & states`
                  : 'Spaced-repetition lessons & regional exams',
              badge: dueReviews > 0 ? `${dueReviews} due` : undefined,
              icon: 'book',
              active: route.name === 'learn',
              to: { name: 'learn' },
            },
            {
              label: 'Explore Atlas',
              description: 'Free-roam globe with capitals, cities & facts',
              badge: 'Reference',
              icon: 'borders',
              active: route.name === 'atlas',
              to: { name: 'atlas' },
            },
            {
              label: 'One-Minute Tour',
              description: 'Interactive introduction to globe controls',
              badge: 'Guided',
              icon: 'compass',
              to: { name: 'tour' },
            },
          ],
        },
      ],
    },
    compete: {
      label: 'Compete',
      groups: [
        {
          items: [
            {
              label: battleMode.title,
              description: battleMode.tagline,
              badge: 'vs Bots',
              icon: 'swords',
              active: isMode('battle'),
              to: { name: 'setup', mode: 'battle' },
            },
            {
              label: 'Play Online',
              description: 'Private rooms with friends & Quick Duel',
              badge: 'Live',
              icon: 'users',
              active: route.name === 'online' || route.name === 'room',
              to: { name: 'online' },
            },
            {
              label: 'Leaderboards',
              description: 'Daily rankings, Duel ladder & all-time',
              icon: 'trophy',
              active: route.name === 'leaderboards',
              to: { name: 'leaderboards' },
            },
          ],
        },
      ],
    },
  }

  const canHover = () =>
    typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches

  const onEnter = (key: CategoryKey, pointerType: string) => {
    if (pointerType === 'touch' || !canHover()) return
    clearTimer()
    if (pinnedMenu && pinnedMenu !== key) setPinnedMenu(null)
    setOpenMenu(key)
  }

  const onLeave = (key: CategoryKey, pointerType: string) => {
    if (pointerType === 'touch' || !canHover()) return
    if (pinnedMenu === key) return
    clearTimer()
    closeTimer.current = window.setTimeout(() => {
      setOpenMenu((current) => (current === key ? null : current))
    }, 140)
  }

  const onTriggerClick = (key: CategoryKey) => {
    play('uiClick')
    clearTimer()
    if (pinnedMenu === key) {
      setPinnedMenu(null)
      setOpenMenu(null)
    } else {
      // If hover-previewed, clicking pins it open instead of immediately toggling it shut.
      setPinnedMenu(key)
      setOpenMenu(key)
    }
  }

  return (
    <header className="topnav" ref={navRef}>
      <div className="topnav__left">
        <button
          type="button"
          className={`topnav__brand${active === 'home' ? ' is-active' : ''}`}
          aria-current={active === 'home' ? 'page' : undefined}
          onClick={() => go({ name: 'home' })}
        >
          <Icon name="globe" size={16} />
          <span>Globetrot</span>
        </button>

        <nav className="topnav__nav" aria-label="Primary">
          <ul className="topnav__list">
            {(Object.keys(menus) as CategoryKey[]).map((key) => (
              <NavCategory
                key={key}
                categoryKey={key}
                label={menus[key].label}
                groups={menus[key].groups}
                isOpen={openMenu === key}
                isActive={active === key}
                onEnter={onEnter}
                onLeave={onLeave}
                onToggle={() => onTriggerClick(key)}
                onSelect={go}
                onBlurOutside={() => {
                  setOpenMenu((curr) => (curr === key ? null : curr))
                  setPinnedMenu((curr) => (curr === key ? null : curr))
                }}
              />
            ))}
          </ul>
        </nav>
      </div>

      <div className="topnav__right">
        <button
          type="button"
          className={`topnav__util${active === 'passport' ? ' is-active' : ''}`}
          aria-current={active === 'passport' ? 'page' : undefined}
          onClick={() => go({ name: 'passport' })}
        >
          <Icon name="star" size={14} />
          <span>Passport</span>
          <span className="topnav__stat">
            L{level} · {found}/{geo.playableIds.length}
          </span>
        </button>
        <button
          type="button"
          className={`topnav__util topnav__util--icon${active === 'settings' ? ' is-active' : ''}`}
          aria-current={active === 'settings' ? 'page' : undefined}
          aria-label="Settings"
          title="Settings"
          onClick={() => go({ name: 'settings' })}
        >
          <Icon name="gear" size={16} />
          <span className="topnav__util-label">Settings</span>
        </button>
        <button
          type="button"
          className={`topnav__menu-btn${mobileOpen ? ' is-active' : ''}`}
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav-drawer"
          aria-label="Menu"
          onClick={() => {
            play('uiClick')
            setMobileOpen((v) => !v)
          }}
        >
          <Icon name={mobileOpen ? 'close' : 'menu'} size={18} />
        </button>
      </div>

      {mobileOpen && (
        <nav id="mobile-nav-drawer" className="topnav__mobile hud-scroll" aria-label="Mobile menu">
          {(Object.keys(menus) as CategoryKey[]).map((key) => (
            <div key={key} className="topnav__mobile-section">
              <p className="topnav__mobile-heading">{menus[key].label}</p>
              {menus[key].groups
                .flatMap((g) => g.items)
                .map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className={`topnav__item${item.active ? ' is-active' : ''}`}
                    aria-current={item.active ? 'page' : undefined}
                    onClick={() => go(item.to)}
                  >
                    <span className="topnav__item-icon">
                      <Icon name={item.icon} size={15} />
                    </span>
                    <span className="topnav__item-body">
                      <span className="topnav__item-title">
                        {item.label}
                        {item.badge && <span className="hud-badge">{item.badge}</span>}
                      </span>
                      <span className="topnav__item-desc">{item.description}</span>
                    </span>
                  </button>
                ))}
            </div>
          ))}
        </nav>
      )}
    </header>
  )
}

function NavCategory({
  categoryKey,
  label,
  groups,
  isOpen,
  isActive,
  onEnter,
  onLeave,
  onToggle,
  onSelect,
  onBlurOutside,
}: {
  categoryKey: CategoryKey
  label: string
  groups: DropdownGroup[]
  isOpen: boolean
  isActive: boolean
  onEnter: (key: CategoryKey, pointerType: string) => void
  onLeave: (key: CategoryKey, pointerType: string) => void
  onToggle: () => void
  onSelect: (route: Route) => void
  onBlurOutside: () => void
}) {
  const menuId = useId()
  return (
    <li
      className="topnav__group"
      onPointerEnter={(event) => onEnter(categoryKey, event.pointerType)}
      onPointerLeave={(event) => onLeave(categoryKey, event.pointerType)}
      onBlur={(event) => {
        // A pointer click in WebKit can blur the trigger without focusing the clicked button.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          onBlurOutside()
        }
      }}
    >
      <button
        type="button"
        className={`topnav__trigger${isActive ? ' is-active' : ''}${isOpen ? ' is-open' : ''}`}
        aria-expanded={isOpen}
        aria-controls={menuId}
        aria-current={isActive ? 'true' : undefined}
        onClick={onToggle}
      >
        <span>{label}</span>
        <Icon name="chevronDown" size={13} />
      </button>
      {isOpen && (
        <div id={menuId} className="topnav__dropdown">
          {groups.map((group, idx) => (
            <div key={group.heading ?? idx} className="topnav__dropdown-group">
              {group.heading && <p className="topnav__dropdown-heading">{group.heading}</p>}
              {group.items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className={`topnav__item${item.active ? ' is-active' : ''}`}
                  aria-current={item.active ? 'page' : undefined}
                  onClick={() => onSelect(item.to)}
                >
                  <span className="topnav__item-icon">
                    <Icon name={item.icon} size={15} />
                  </span>
                  <span className="topnav__item-body">
                    <span className="topnav__item-title">
                      {item.label}
                      {item.badge && <span className="hud-badge">{item.badge}</span>}
                    </span>
                    <span className="topnav__item-desc">{item.description}</span>
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </li>
  )
}

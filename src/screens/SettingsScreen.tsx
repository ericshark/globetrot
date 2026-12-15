import { useState, type ChangeEvent } from 'react'
import { useApp } from '../app/AppContext'
import { createBackup, readBackup } from '../game/profile/backup'
import { MAX_PROFILE_BYTES } from '../game/profile/sanitize'
import { configureSound, play } from '../audio/sound'
import { GUIDE_MODES } from '../game/profile/settings'
import { Choice, Switch } from '../ui/controls'
import { SidePanel } from '../ui/SidePanel'
import { AccountSection } from './account/AccountSection'
import { SignInSheet } from './account/SignInSheet'

export function SettingsScreen({ onClose }: { onClose: () => void }) {
  const { preferences, setPreferences, resetProfile, profile, restore, navigate, account } =
    useApp()
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  const [guidesQueued, setGuidesQueued] = useState(false)

  const exportBackup = () => {
    const url = URL.createObjectURL(
      new Blob([createBackup(profile, preferences)], { type: 'application/json' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = `globetrot-backup-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const importBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > MAX_PROFILE_BYTES) {
      setRestoreMessage('That file is too large to be a Globetrot backup.')
      return
    }
    const backup = readBackup(await file.text())
    if (!backup) {
      setRestoreMessage('That file is not a Globetrot backup.')
      return
    }
    if (window.confirm('Replace your current progress with this backup?')) {
      restore(backup.profile, backup.preferences)
      setRestoreMessage('Backup restored.')
    }
  }

  const reset = () => {
    if (
      window.confirm(
        account.me?.account
          ? 'Delete all your stats and personal bests, including the copy in your account? This cannot be undone.'
          : 'Delete all your stats and personal bests? This cannot be undone.',
      )
    ) {
      resetProfile()
    }
  }

  if (signingIn) return <SignInSheet onClose={() => setSigningIn(false)} />

  return (
    <SidePanel
      title="Settings"
      subtitle="Audio, motion, map overlays, and account preferences."
      backLabel="Home"
      onBack={onClose}
    >
      <div className="switches">
        <Switch
          label="Sound effects"
          checked={preferences.sound}
          onChange={(sound) => {
            configureSound({ enabled: sound, volume: preferences.volume })
            setPreferences({ sound })
            if (sound) play('hit')
          }}
        />
        <label className="slider">
          <span>Volume</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={preferences.volume}
            disabled={!preferences.sound}
            onChange={(event) => setPreferences({ volume: Number(event.target.value) })}
            onPointerUp={() => play('pin')}
          />
        </label>
      </div>
      <Choice
        label="Motion"
        value={preferences.motion}
        onChange={(motion) => setPreferences({ motion })}
        options={[
          {
            value: 'system',
            label: 'System',
            hint: 'Follow your device’s reduced-motion setting.',
          },
          { value: 'reduced', label: 'Reduced', hint: 'Short camera moves, no animations.' },
          { value: 'full', label: 'Full' },
        ]}
      />
      <Choice
        label="Distances"
        value={preferences.units}
        onChange={(units) => setPreferences({ units })}
        options={[
          { value: 'km', label: 'Kilometres' },
          { value: 'mi', label: 'Miles' },
        ]}
      />
      <Choice
        label="Placing pins"
        value={preferences.placement}
        onChange={(placement) => setPreferences({ placement })}
        options={[
          { value: 'tap', label: 'Tap the globe' },
          {
            value: 'crosshair',
            label: 'Crosshair',
            hint: 'Turn the globe under a fixed crosshair, then drop the pin: precise on phones.',
          },
        ]}
      />
      <div className="switches">
        <Switch
          label="Country borders"
          checked={preferences.showBorders}
          onChange={(showBorders) => setPreferences({ showBorders })}
        />
        <Switch
          label="Latitude and longitude grid"
          checked={preferences.showGrid}
          onChange={(showGrid) => setPreferences({ showGrid })}
        />
      </div>

      <AccountSection onSignIn={() => setSigningIn(true)} />

      <div className="field">
        <p className="field__label">Your progress lives in this browser</p>
        <div className="settings__actions">
          <button type="button" className="button button--ghost" onClick={exportBackup}>
            Download a backup
          </button>
          <label className="button button--ghost">
            Restore a backup
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={importBackup}
            />
          </label>
        </div>
        {restoreMessage && <p className="field__hint">{restoreMessage}</p>}
      </div>

      <div className="settings__actions">
        <button
          type="button"
          className="button button--ghost"
          onClick={() => {
            setPreferences({ pendingGuides: [...GUIDE_MODES] })
            setGuidesQueued(true)
          }}
        >
          Show “How to play” again
        </button>
        <button
          type="button"
          className="button button--ghost"
          onClick={() => navigate({ name: 'tour' })}
        >
          Take the tour again
        </button>
        <button type="button" className="button button--danger" onClick={reset}>
          Reset all progress
        </button>
      </div>
      {guidesQueued && (
        <p role="status" className="field__hint">
          A guide will open the next time you play each mode.
        </p>
      )}
      <p className="settings__credit">
        Imagery: NASA Blue Marble and Black Marble. Borders: Natural Earth. Both public domain.{' '}
        <button
          type="button"
          className="button button--link"
          onClick={() => navigate({ name: 'privacy' })}
        >
          Privacy
        </button>{' '}
        <button
          type="button"
          className="button button--link"
          onClick={() => navigate({ name: 'credits' })}
        >
          Credits
        </button>
      </p>
    </SidePanel>
  )
}

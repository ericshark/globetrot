/** Shows globe progress without covering menus that can already be used. */
export function LoadingOverlay({
  dataReady,
  canBrowse,
  globe,
  error,
  onRetry,
}: {
  dataReady: boolean
  canBrowse: boolean
  /** The 3D scene's first load: how far it has got, and whether the Earth is ready. */
  globe: { progress: number; ready: boolean }
  error: string | null
  onRetry: () => void
}) {
  if (globe.ready && dataReady && !error) return null
  const stageOnly = canBrowse && !error

  return (
    <div
      key={stageOnly ? 'stage' : 'full'}
      className={stageOnly ? 'loading loading--stage' : 'loading'}
      role="status"
    >
      {error ? (
        <>
          <p className="error">Could not load the game: {error}</p>
          <button type="button" className="button button--primary" onClick={onRetry}>
            Try again
          </button>
        </>
      ) : (
        <>
          {!stageOnly && <p className="loading__title">Globetrot</p>}
          <p>Loading Earth…</p>
          <div className="loading__bar">
            <span style={{ width: `${globe.ready ? 100 : globe.progress}%` }} />
          </div>
        </>
      )}
    </div>
  )
}

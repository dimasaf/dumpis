import { ArrowRightIcon, SquaresFourIcon, TreeStructureIcon } from '@phosphor-icons/react'
import { cancelLayout, tidy, useTidy } from '../state/tidy'

const options = [
  ['Flow', ArrowRightIcon, 'Follow connections from left to right'],
  ['Tree', TreeStructureIcon, 'Branch down from the main idea'],
  ['Grid', SquaresFourIcon, 'Align cards in reading order'],
] as const

export function Tidy({ close }: { close: () => void }) {
  return options.map(([kind, Icon, description]) => (
    <button
      type="button"
      key={kind}
      className="nav"
      aria-label={kind}
      onClick={() => {
        close()
        void tidy(kind)
      }}
    >
      <Icon aria-hidden />
      <span>
        {kind}
        <span className="muted block text-xs">{description}</span>
      </span>
    </button>
  ))
}

export function TidyStatus() {
  const { working, error } = useTidy()
  if (!working && !error) return null
  return (
    <div className="panel status" style={{ bottom: 'max(148px, 20vh)' }}>
      <span role={error ? 'alert' : 'status'}>{error ?? 'Arranging selection…'}</span>
      <button
        type="button"
        aria-label={working ? 'Cancel layout' : undefined}
        onClick={cancelLayout}
      >
        {working ? 'Cancel' : 'Dismiss'}
      </button>
    </div>
  )
}

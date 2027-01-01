import { useEffect } from 'react'
import { LATER, READY, type Tool } from './catalog'
import { Icon } from './Icon'
import { useKept, useStore } from './kept'
import { scansChanged } from './news'
import { Notices } from './Notices'
import { listDocuments, type ListedDocument } from './store/documents'
import { useObjectUrl } from './useObjectUrl'

const MOST_RECENT = 6

function Card({ tool }: { tool: Tool }) {
  return (
    <li>
      <a className="card" href={`#${tool.id}`}>
        <Icon name={tool.icon} />
        <strong>{tool.name}</strong>
        <span className="about">{tool.about}</span>
      </a>
    </li>
  )
}

function Picture({ picture }: { picture: Blob }) {
  return <img src={useObjectUrl(picture)} alt="" />
}

/** The newest saved scans. Opening one goes straight to it. */
function RecentScans({ onOpen }: { onOpen(documentId: string): void }) {
  // Kept, so that the list is there at once when coming back.
  const [scans, setScans] = useKept<ListedDocument[] | undefined>('recent-scans', undefined)
  const changes = useStore(scansChanged)
  useEffect(() => {
    let current = true
    listDocuments().then(
      (all) => current && setScans(all),
      () => {}, // The scanner itself says what is wrong with the storage.
    )
    return () => {
      current = false
    }
  }, [changes])

  return (
    <section aria-labelledby="recent">
      <h2 id="recent">Recent scans</h2>
      {scans?.length === 0 && <p className="note">Your newest scans will show here. They stay on this device.</p>}
      {scans !== undefined && scans.length > 0 && (
        <ul className="recent">
          {scans.slice(0, MOST_RECENT).map(({ id, name, thumb }) => (
            <li key={id}>
              <a
                href="#scan"
                data-scan={id}
                onClick={(event) => {
                  if (event.ctrlKey || event.metaKey || event.shiftKey) return
                  event.preventDefault()
                  onOpen(id)
                }}
              >
                <span className="paper">{thumb ? <Picture picture={thumb} /> : <Icon name="scan" />}</span>
                <span className="name">{name}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function Home({ onOpenScan, onUpdate }: { onOpenScan(documentId: string): void; onUpdate(): void }) {
  const [open, setOpen] = useKept('later-open', false)
  return (
    <>
      <Notices onUpdate={onUpdate} />
      <section aria-label="Tools">
        <ul className="cards main-cards">
          {READY.map((tool) => (
            <Card key={tool.id} tool={tool} />
          ))}
        </ul>
      </section>

      <RecentScans onOpen={onOpenScan} />

      <details className="fold" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>
          <h2>Coming later</h2>
          <span>{LATER.flatMap((group) => group.tools).length} tools</span>
          <Icon name="down" />
        </summary>
        {LATER.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h3>{group.title}</h3>
            <ul className="cards later-cards">
              {group.tools.map((tool) => (
                <Card key={tool.id} tool={tool} />
              ))}
            </ul>
          </section>
        ))}
      </details>
    </>
  )
}

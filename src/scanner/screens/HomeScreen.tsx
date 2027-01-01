import { explain } from '../../explain'
import { scansAreKept } from '../../platform/storage'
import { matches } from '../search'
import { listDocuments, type ListedDocument } from '../../store/documents'
import { Dock } from './Dock'
import { Icon } from './Icon'
import { Sheet } from './Sheet'
import { useStored } from './useStored'

interface Props {
  /** Settles when changes that are still being saved are done. */
  saved: Promise<unknown> | undefined
  /** Goes up when pages were cleaned up in the background. */
  version: number
  search: string
  onSearch(search: string): void
  onCamera(): void
  onFiles(files: File[]): void
  onOpen(documentId: string): void
  onMessage(message: string): void
}

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function describe({ updated, pageIds, unfinished, waiting }: ListedDocument): string {
  const state = waiting ? 'Cleaning up…' : unfinished > 0 ? 'Not finished' : DATE.format(updated)
  const pages = pageIds.length === 1 ? '' : `, ${pageIds.length} pages`
  return `${state}${pages}`
}

export function HomeScreen({ saved, version, search, onSearch, onCamera, onFiles, onOpen, onMessage }: Props) {
  const [stored] = useStored(
    async () => ({ documents: await listDocuments(), kept: await scansAreKept() }),
    saved,
    version,
    (error) => onMessage(explain(error)),
  )
  const documents = stored?.documents.filter(({ name }) => matches(name, search))

  return (
    <>
      {stored?.documents.length === 0 && (
        <div className="empty">
          <div className="blank"><Icon name="corners" /></div>
          <h2>Scan your first page</h2>
          <p>Lay it flat on a darker surface. DocTools finds the edges and gives you a clean, straight copy.</p>
          <p className="note">Your scans stay on this device.</p>
        </div>
      )}
      {stored !== undefined && stored.documents.length > 0 && (
        <>
          <h2>Your scans</h2>
          {!stored.kept && <p className="note">Your browser may clear these if the device runs out of space. Save a copy of any you must keep.</p>}
          <input
            type="search"
            className="field"
            aria-label="Search your scans"
            placeholder="Search by name"
            value={search}
            onChange={({ target }) => onSearch(target.value)}
          />
          <p className="note" aria-live="polite">{documents!.length === 0 && 'No scan has that name.'}</p>
          <ul className="sheets">
            {documents!.map((document) => (
              <li key={document.id}>
                <button type="button" onClick={() => onOpen(document.id)}>
                  <Sheet thumb={document.thumb} />
                  <strong>{document.name}</strong>
                  <small>{describe(document)}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <Dock onCamera={onCamera} onFiles={onFiles} />
    </>
  )
}

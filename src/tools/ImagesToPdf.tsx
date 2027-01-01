import { useRef, useState, type MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { describeSize } from '../files/names'
import type { Paper } from '../files/pdf'
import { Icon } from '../Icon'
import { useKept, useStore } from '../kept'
import { useObjectUrl } from '../useObjectUrl'
import { Choice, DropBox, Picker, useDrop } from './parts'
import { addPhotos, clearPhotos, dropPdf, makePhotoPdf, movePhoto, photoList, removePhoto } from './photo-list'
import { SaveResult } from './SaveResult'

function Thumb({ picture }: { picture: Blob }) {
  return <span className="thumb"><img src={useObjectUrl(picture)} alt="" /></span>
}

export default function ImagesToPdf() {
  const { photos, opening, skipped, made, problem } = useStore(photoList)
  const [paper, setPaper] = useKept<Paper>('images-paper', 'a4')
  const [said, setSaid] = useState('')
  const list = useRef<HTMLOListElement>(null)
  const add = (files: File[]) => {
    setSaid('')
    void addPhotos(files)
  }
  const over = useDrop(add)

  const move = (event: MouseEvent<HTMLButtonElement>, from: number, to: number) => {
    const button = event.currentTarget
    if (to < 0 || to >= photos.length) return
    flushSync(() => {
      movePhoto(from, to)
      setSaid(`${photos[from]!.name} moved to position ${to + 1} of ${photos.length}.`)
    })
    // Moving the row can drop keyboard focus, so put it back on the same arrow.
    button.focus()
  }

  function remove(place: number) {
    flushSync(() => {
      removePhoto(photos[place]!.id)
      setSaid(`${photos[place]!.name} removed, ${photos.length - 1} left.`)
    })
    // Keyboard users carry on at the photo that took its place.
    const buttons = list.current?.querySelectorAll<HTMLElement>('.remove')
    buttons?.[Math.min(place, buttons.length - 1)]?.focus()
  }

  return (
    <>
      <DropBox over={over} icon="photos" hint="Drop pictures here">
        <Picker label="Pictures to add" accept="image/*,.heic,.heif" multiple onFiles={add}><Icon name="add" /> Add pictures</Picker>
      </DropBox>
      <p className="note" role="status">{opening ? `Opening picture ${opening.place} of ${opening.total}…` : said}</p>
      {skipped.length > 0 && (
        <div className="failure" role="alert">
          <p>{skipped.length === 1 ? '1 picture could not be used.' : `${skipped.length} pictures could not be used.`}</p>
          <ul>{skipped.map((reason, i) => <li key={i}>{reason}</li>)}</ul>
        </div>
      )}
      {photos.length > 0 && (
        <>
          <section aria-labelledby="order">
            <div className="heading">
              <h2 id="order">{photos.length === 1 ? '1 picture' : `${photos.length} pictures, in this order`}</h2>
              <button type="button" className="quiet" onClick={() => { clearPhotos(); setSaid('All pictures removed.') }}>Remove all</button>
            </div>
            <ol className="order" ref={list}>
              {photos.map(({ id, name, thumb }, i) => (
                <li key={id}>
                  <Thumb picture={thumb} />
                  <span className="name">{name}</span>
                  {/* Not really disabled at the ends, which would lose the place of keyboard users. */}
                  <button type="button" className="plain" aria-disabled={i === 0} onClick={(event) => move(event, i, i - 1)} aria-label={`Move ${name} up`}>↑</button>
                  <button type="button" className="plain" aria-disabled={i === photos.length - 1} onClick={(event) => move(event, i, i + 1)} aria-label={`Move ${name} down`}>↓</button>
                  <button type="button" className="plain remove" onClick={() => remove(i)} aria-label={`Remove ${name}`}><Icon name="close" /></button>
                </li>
              ))}
            </ol>
          </section>
          <Choice
            label="Page size"
            options={[['a4', 'A4'], ['letter', 'Letter'], ['fit', 'Fit to picture']]}
            value={paper}
            onChange={(next) => {
              setPaper(next)
              dropPdf()
            }}
          />
          {made ? (
            <SaveResult made={made} title={`PDF ready, ${photos.length === 1 ? '1 page' : `${photos.length} pages`}, ${describeSize(made.save.size)}`} />
          ) : (
            <div>
              <button type="button" className="wide" aria-disabled={opening !== undefined} onClick={() => opening || void makePhotoPdf(paper)}>Make PDF</button>
              <p className="note" role="status">{problem}</p>
            </div>
          )}
        </>
      )}
    </>
  )
}

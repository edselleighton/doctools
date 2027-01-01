import { Icon } from './Icon'
import { useObjectUrl } from '../../useObjectUrl'

function Picture({ picture }: { picture: Blob }) {
  return <img src={useObjectUrl(picture)} alt="" />
}

/** A page lying on the desk, or an empty frame if it is not finished yet. */
export function Sheet({ thumb }: { thumb: Blob | undefined }) {
  return <span className="sheet">{thumb ? <Picture picture={thumb} /> : <Icon name="corners" />}</span>
}

/** Simple line icons, drawn on a 24 by 24 grid. They always sit beside or inside something with a name. */
const PATHS = {
  camera: 'M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
  photos: 'M4 5h16v14H4Z M4 16l4.5-4.5 4 4 2.5-2.5 5 5 M15.5 9.5h.01',
  light: 'M13 3L5 14h6l-1 7 8-11h-6Z',
  close: 'M6 6l12 12 M18 6L6 18',
  back: 'M19 12H5 M11 6l-6 6 6 6',
  rotate: 'M19 12a7 7 0 1 1-2.6-5.4 M17 3v4h-4',
  corners: 'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5',
  forward: 'M5 12h14 M13 6l6 6-6 6',
  rename: 'M4 20h4L19 9l-4-4L4 16Z M13 7l4 4',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  share: 'M12 15V4 M8 7.5L12 3.5l4 4 M8 11H5v9h14v-9h-3',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  save: 'M12 4v11 M7 10.5l5 5 5-5 M5 20h14',
}

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

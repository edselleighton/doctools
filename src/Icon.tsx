/** Simple line icons, drawn on a 24 by 24 grid. They always sit beside something with a name. */
const PATHS = {
  scan: 'M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M8 8h8v8H8Z M3 12h18',
  toPdf: 'M3 4h9v8H3Z M3 10l3-2.5 3 3 M15 8h5v12h-9v-4 M14 16h3',
  toImage: 'M12 4H4v13h4 M7 8h3 M11 9h10v11H11Z M11 17l3-3 3 3 1.5-1.5L21 18 M17.5 12h.01',
  merge: 'M5 4v4l7 5 7-5V4 M12 13v7 M9 17l3 3 3-3',
  split: 'M12 4v6 M12 10l-7 5v5 M12 10l7 5v5 M2.5 17.5L5 20l2.5-2.5 M16.5 17.5L19 20l2.5-2.5',
  pages: 'M4 4h6v7H4Z M14 4h6v7h-6Z M4 15h6v5H4Z M17 14v6 M14 17h6',
  rotate: 'M19 12a7 7 0 1 1-2.6-5.4 M17 3v4h-4',
  crop: 'M7 3v14h14 M3 7h14v14',
  compress: 'M9 4v5H4 M15 4v5h5 M9 20v-5H4 M15 20v-5h5',
  repair: 'M14 6a4 4 0 0 1 5-1l-3 3 1 2 2 0 2-2a4 4 0 0 1-6 5l-7 7-3-3 7-7a4 4 0 0 1 2-4Z',
  edit: 'M4 20h4L19 9l-4-4L4 16Z M13 7l4 4',
  sign: 'M3 16c3-9 6-11 6-7s-4 8-2 8 3-4 5-4 0 3 2 3 2-2 4-2h2 M3 20.5h18',
  form: 'M3 7h18v10H3Z M7 10v4 M11 14h6',
  stamp: 'M9 13c1-2 1-3 0-5a3 3 0 1 1 6 0c-1 2-1 3 0 5h4v4H5v-4Z M5 20.5h14',
  numbers: 'M5 6l2-1.5V11 M14 6c1-2 5-2 5 .5 0 2-5 2.5-5 4.5h5 M5 15h14 M5 19h14',
  redact: 'M5 5h14 M5 19h9 M4 10h16v4H4Z M7 12h10',
  lock: 'M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 7 0v3 M12 15v2',
  unlock: 'M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2 M12 15v2',
  swap: 'M4 8h14 M14.5 4.5L18 8l-3.5 3.5 M20 16H6 M9.5 12.5L6 16l3.5 3.5',
  text: 'M6 3h8l4 4v14H6Z M9 11h6 M9 14h6 M9 17h4',
  table: 'M4 5h16v14H4Z M4 10h16 M4 14.5h16 M10 5v14',
  slides: 'M4 4h16v11H4Z M12 15v3 M8 20.5l4-2.5 4 2.5 M8 11V9 M12 11V7 M16 11V8.5',
  web: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z M3.5 12h17 M12 3.5c-5 5-5 12 0 17 M12 3.5c5 5 5 12 0 17',
  archive: 'M4 5h16v4H4Z M5.5 9v11h13V9 M10 13h4',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z M15.5 15.5L20 20 M8 9h5 M10.5 9v5',
  compare: 'M4 5h6v14H4Z M14 5h6v14h-6Z M6 9h2 M6 12h2 M16 9h2 M16 15h2',
  hash: 'M9 4L7 20 M17 4l-2 16 M4 9h16 M4 15h16',
  list: 'M5 6h.01 M5 12h.01 M5 18h.01 M9 6h10 M9 12h10 M9 18h6',
  translate: 'M3 6h10 M8 4v2 M11 6c-1 4-4 6-7 7 M5 9c1 2 3 3.5 5 4 M12 20l4-9 4 9 M13.5 17h5',
  down: 'M6 9l6 6 6-6',
  back: 'M19 12H5 M11 6l-6 6 6 6',
  camera: 'M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
  photos: 'M4 5h16v14H4Z M4 16l4.5-4.5 4 4 2.5-2.5 5 5 M15.5 9.5h.01',
  light: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z M12 2.5v2 M12 19.5v2 M2.5 12h2 M19.5 12h2 M5.3 5.3l1.4 1.4 M17.3 17.3l1.4 1.4 M5.3 18.7l1.4-1.4 M17.3 6.7l1.4-1.4',
  dark: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z',
  device: 'M3 4.5h18v12H3Z M9 20h6 M12 16.5V20',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  save: 'M12 4v11 M7 10.5l5 5 5-5 M5 20h14',
  share: 'M12 15V4 M8 7.5L12 3.5l4 4 M8 11H5v9h14v-9h-3',
  close: 'M6 6l12 12 M18 6L6 18',
  add: 'M12 5v14 M5 12h14',
}

export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

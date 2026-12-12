const paths = {
  artist: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-1a7 6 0 0 1 7-6h2a7 6 0 0 1 7 6v1',
  similar: 'M2 10v4 M6 6v12 M10 3v18 M14 8v8 M18 5v14 M22 10v4',
  backup: 'M12 3v12 M7 10l5 5 5-5 M4 14v6h16v-6',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  disc: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M6 12a6 6 0 0 1 6-6 M18 12a6 6 0 0 1-6 6',
  heart: 'M20.5 5.6c-2.3-2.4-6.1-2.2-8.5.7C9.6 3.4 5.8 3.2 3.5 5.6c-2.4 2.5-2.1 6 .3 8.4L12 21l8.2-7c2.4-2.4 2.7-5.9.3-8.4Z',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2',
  queue: 'M3 5h18M3 12h9M3 19h7 M17 11v10l6-5z',
  add: 'M5 12h14M12 5v14',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M16 16l5 5',
  expand: 'M14 4h6v6 M20 4l-7 7 M10 20H4v-6 M4 20l7-7',
  refresh: 'M4 5v5h5 M4 10a8 8 0 0 1 15-2 M20 19v-5h-5 M20 14a8 8 0 0 1-15 2',
  prev: 'M19 5v14L8 12zM5 5v14',
  next: 'M5 5v14l11-7zM19 5v14',
  play: 'M6 4.7q0-1.9 1.8-.9l12 7.2q1.6 1 0 2l-12 7.2q-1.8 1-1.8-.9Z',
  pause: 'M6 5h3v14H6zM15 5h3v14h-3z',
  sequence: 'M3 6h18 M3 12h18 M3 18h15 M16 15l3 3-3 3',
  repeat: 'M16 2l4 4-4 4 M20 6H7a4 4 0 0 0-4 4v3 M8 22l-4-4 4-4 M4 18h13a4 4 0 0 0 4-4v-3',
  one: 'M16 2l4 4-4 4 M20 6H7a4 4 0 0 0-4 4v3 M8 22l-4-4 4-4 M4 18h13a4 4 0 0 0 4-4v-3 M11 11l1.5-1v4',
  shuffle: 'M3 6h2c7 0 6 12 13 12h3 M18 15l3 3-3 3 M3 18h2q3 0 5-4 M14 9q2-3 4-3h3 M18 3l3 3-3 3',
  volume: 'M3 9v6h4l5 4V5L7 9z M16 8a6 6 0 0 1 0 8 M19 5a10 10 0 0 1 0 14',
  mute: 'M3 9v6h4l5 4V5L7 9z M17 10l5 5m0-5-5 5',
  more: 'M5 12h.1 M12 12h.1 M19 12h.1',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M14 5l-7 7 7 7',
  edit: 'M4 16 16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1z M14 6l4 4',
  link: 'M14 4h6v6 M20 4 10 14 M10 5H4v15h15v-6',
  up: 'M6 10l6-6 6 6 M12 4v16',
  down: 'M6 14l6 6 6-6 M12 20V4',
  done: 'M4 12l5 5L20 6',
  note: 'M9 17V6l11-2v12 M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M20 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  trash: 'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7m4-7v7'
};

export function icon(name) {
  const fill = ['play', 'pause', 'prev', 'next', 'liked'].includes(name);
  return `<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"
    stroke-width="${name === 'more' ? 3.6 : 1.85}" fill="${fill ? 'currentColor' : 'none'}"><path d="${paths[name === 'liked' ? 'heart' : name]}"/></svg>`;
}

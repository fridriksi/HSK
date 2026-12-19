import type { FC } from 'hono/jsx';

/**
 * Eitt táknasett fyrir allan vefinn og vefumsjón.
 * Öll tákn eru teiknuð með sömu línuþykkt og fá lit úr CSS (.icon), svo þau eru alls staðar eins á litinn.
 */
const PATHS = {
  chevronRight: <path d="M9 6l6 6-6 6" />,
  chevronLeft: <path d="M15 6l-6 6 6 6" />,
  chevronUp: <path d="M6 15l6-6 6 6" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="1.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  pin: <><path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0113 0C18.5 14.8 12 21 12 21z" /><circle cx="12" cy="9.8" r="2.3" /></>,
  stopwatch: <><circle cx="12" cy="13.5" r="7" /><path d="M12 13.5V10M10 3.5h4M12 3.5v3M18 7.5l1.5-1.5" /></>,
  sitemap: <><rect x="9" y="3.5" width="6" height="4.5" rx="1" /><rect x="3.5" y="16" width="6" height="4.5" rx="1" /><rect x="14.5" y="16" width="6" height="4.5" rx="1" /><path d="M12 8v4M6.5 16v-4h11v4" /></>,
  checklist: <><path d="M11 6.5h9M11 12h9M11 17.5h9" /><path d="M3.5 6.5L5 8l2.5-3M3.5 12L5 13.5l2.5-3M3.5 17.5L5 19l2.5-3" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  file: <><path d="M14 3.5H7a1.5 1.5 0 00-1.5 1.5v14A1.5 1.5 0 007 20.5h10a1.5 1.5 0 001.5-1.5V8z" /><path d="M14 3.5V8h4.5" /></>,
  download: <><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5" /><path d="M4.5 19.5h15" /></>,
  upload: <><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5" /><path d="M4.5 19.5h15" /></>,
  external: <><path d="M14 4.5h5.5V10M19.5 4.5L11 13" /><path d="M17 14v4.5a1.5 1.5 0 01-1.5 1.5h-10A1.5 1.5 0 014 18.5v-10A1.5 1.5 0 015.5 7H10" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  mail: <><rect x="3.5" y="5.5" width="17" height="13" rx="1.5" /><path d="M4 7l8 6 8-6" /></>,
  phone: <path d="M5 4.5h3.5l1.5 4-2 1.3a10 10 0 005.2 5.2l1.3-2 4 1.5V18a1.5 1.5 0 01-1.6 1.5A15 15 0 013.5 6.1 1.5 1.5 0 015 4.5z" />,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="1.5" /><circle cx="9" cy="10" r="1.8" /><path d="M20.5 16l-5-5-8.5 8.5" /></>,
  facebook: <path d="M14.5 8.5H16V5h-2a4 4 0 00-4 4v2.5H8V15h2v6h3.5v-6H16l.5-3.5h-3V9.5a1 1 0 011-1z" />,
  link: <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1.2 1.2M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1.2-1.2" />,
  share: <><circle cx="17.5" cy="5.5" r="2.5" /><circle cx="6.5" cy="12" r="2.5" /><circle cx="17.5" cy="18.5" r="2.5" /><path d="M8.7 10.7l6.6-3.9M8.7 13.3l6.6 3.9" /></>,
  instagram: <><rect x="3.5" y="3.5" width="17" height="17" rx="4.5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r=".6" /></>,
  youtube: <><rect x="2.5" y="5.5" width="19" height="13" rx="3.5" /><path d="M10 9.2v5.6l4.8-2.8z" /></>,
  tiktok: <path d="M13.5 3.5v11.2a3.3 3.3 0 11-3.3-3.3M13.5 3.5c.4 2.6 2.2 4.3 5 4.5" />,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.2 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.2-3.5-8.5s1.1-6.1 3.5-8.5z" /></>,
  dashboard: <><rect x="4" y="4" width="6.5" height="7.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="4.5" rx="1.5" /><rect x="4" y="14.5" width="6.5" height="5.5" rx="1.5" /><rect x="13.5" y="11.5" width="6.5" height="8.5" rx="1.5" /></>,
  news: <><path d="M5 4.5h11.5v14a1.5 1.5 0 001.5 1.5H6.5A1.5 1.5 0 015 18.5z" /><path d="M16.5 9h2.5v9.5a1.5 1.5 0 01-1.5 1.5M8 8.5h5.5M8 12h5.5M8 15.5h3.5" /></>,
  trophy: <><path d="M8 4.5h8V10a4 4 0 01-8 0z" /><path d="M8 6.5H5v1.5a3 3 0 003 3M16 6.5h3v1.5a3 3 0 01-3 3M12 14v3M8.5 20h7M9.5 20l.5-3h4l.5 3" /></>,
  medal: <><circle cx="12" cy="14.5" r="5" /><path d="M9 10L6.5 3.5h4L12 7M15 10l2.5-6.5h-4L12 7M12 12.5v4" /></>,
  users: <><circle cx="9" cy="8.5" r="3.2" /><path d="M3.5 19.5a5.5 5.5 0 0111 0" /><circle cx="16.5" cy="9.5" r="2.5" /><path d="M15.5 14.2a4.5 4.5 0 015 5.3" /></>,
  folder: <path d="M3.5 7A1.5 1.5 0 015 5.5h4.2l2 2.3H19A1.5 1.5 0 0120.5 9.3v8.7a1.5 1.5 0 01-1.5 1.5H5A1.5 1.5 0 013.5 18z" />,
  gavel: <><path d="M13.5 4.5l6 6M11 7l6 6M12.3 5.7l-3.5 3.5 6 6 3.5-3.5M11.8 12.2L5 19" /><path d="M4 20.5h8" /></>,
  layout: <><rect x="3.5" y="4.5" width="17" height="15" rx="1.5" /><path d="M3.5 9h17M9.5 9v10.5" /></>,
  sliders: <path d="M6 4v5M6 13v7M12 4v9M12 17v3M18 4v3M18 11v9M4 11h4M10 15h4M16 9h4" />,
  star: <path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z" />,
  user: <><circle cx="12" cy="8.5" r="3.7" /><path d="M5 20a7 7 0 0114 0" /></>,
  inbox: <><path d="M4 13.5l2.2-8A1.5 1.5 0 017.6 4.5h8.8a1.5 1.5 0 011.4 1L20 13.5V18a1.5 1.5 0 01-1.5 1.5h-13A1.5 1.5 0 014 18z" /><path d="M4 13.5h4.5l1 2h5l1-2H20" /></>,
  clipboard: <><rect x="5" y="4.5" width="14" height="16" rx="1.5" /><path d="M9 4.5V3.5h6v1M8.5 10h7M8.5 13.5h7M8.5 17h4" /></>,
  logout: <><path d="M10 4.5H6A1.5 1.5 0 004.5 6v12A1.5 1.5 0 006 19.5h4" /><path d="M14.5 8l4 4-4 4M18.5 12H9.5" /></>,
  chart: <><path d="M4 20h16" /><path d="M7 16.5v-5M12 16.5V7M17 16.5v-8" /></>,
  eye: <><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></>,
  eyeOff: <><path d="M3 3l18 18" /><path d="M10.6 5.6c.5-.1.9-.1 1.4-.1 6 0 9.5 6.5 9.5 6.5a17 17 0 01-2.6 3.4M6.5 6.6C3.9 8.3 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.7 0 3.2-.5 4.5-1.2" /><path d="M9.9 9.9a2.8 2.8 0 004 4" /></>,
  key: <><circle cx="8" cy="15" r="3.8" /><path d="M10.8 12.3L19 4.5M16 7.5l2.5 2.5M14 9.5l2 2" /></>,
  home: <><path d="M4 11l8-6.5 8 6.5" /><path d="M6 9.5V19a1 1 0 001 1h3.5v-5.5h3V20H17a1 1 0 001-1V9.5" /></>,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.2" /></>,
  help: <><circle cx="12" cy="12" r="8.5" /><path d="M9.6 9.6a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6M12 16.8v.2" /></>,
  expand: <path d="M7 7l5 5-5 5M13 7l5 5-5 5" />,
  collapse: <path d="M17 7l-5 5 5 5M11 7l-5 5 5 5" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  contacts: <><rect x="5" y="3.5" width="14" height="17" rx="1.5" /><circle cx="12" cy="10" r="2.5" /><path d="M8.5 16.5c.6-1.8 2-2.7 3.5-2.7s2.9.9 3.5 2.7M3 7.5h2M3 12h2M3 16.5h2" /></>,
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  arrowUp: <path d="M12 19V5M6.5 10.5L12 5l5.5 5.5" />,
  arrowDown: <path d="M12 5v14M6.5 13.5L12 19l5.5-5.5" />,
  undo: <><path d="M9 14L4.5 9.5 9 5" /><path d="M4.5 9.5H15a4.5 4.5 0 010 9h-3" /></>,
  redo: <><path d="M15 14l4.5-4.5L15 5" /><path d="M19.5 9.5H9a4.5 4.5 0 000 9h3" /></>,
  grip: <><circle cx="9" cy="6" r=".9" /><circle cx="15" cy="6" r=".9" /><circle cx="9" cy="12" r=".9" /><circle cx="15" cy="12" r=".9" /><circle cx="9" cy="18" r=".9" /><circle cx="15" cy="18" r=".9" /></>,
  alert: <><path d="M12 4l9 16H3z" /><path d="M12 10v4.5M12 17.3v.2" /></>,
} as const;

export type IconName = keyof typeof PATHS;

export const Icon: FC<{ name: IconName; label?: string; class?: string }> = ({ name, label, class: cls }) => (
  <svg class={cls ? `icon ${cls}` : 'icon'} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden={label ? undefined : 'true'} role={label ? 'img' : undefined} aria-label={label}>
    {PATHS[name]}
  </svg>
);

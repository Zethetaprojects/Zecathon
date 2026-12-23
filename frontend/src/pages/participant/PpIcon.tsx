/** The participants' portal icons (from the design), drawn like the site's pg-ic line icons. */
const SVG: Record<string, string> = {
  mute: "<path d=\"M11 5L6 9H2v6h4l5 4zM23 9l-6 6M17 9l6 6\"/>",
  check: "<path d=\"M5 12l5 5 9-10\"/>",
  right: "<path d=\"M5 12h14M13 6l6 6-6 6\"/>",
  file: "<path d=\"M6 2h9l5 5v15H6z\"/><path d=\"M14 2v6h6\"/>",
  users: "<circle cx=\"9\" cy=\"8\" r=\"3\"/><circle cx=\"17\" cy=\"9\" r=\"2.5\"/><path d=\"M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.5c3 0 6 2 6 5.5\"/>",
  copy: "<rect x=\"9\" y=\"9\" width=\"12\" height=\"12\" rx=\"2\"/><path d=\"M5 15V5a2 2 0 0 1 2-2h10\"/>",
  github: "<path d=\"M9 19c-4 1.5-4-2-6-2.5M15 21v-3.5a3 3 0 0 0-.9-2.4c3-.3 6-1.5 6-6.6a5 5 0 0 0-1.4-3.6 4.7 4.7 0 0 0-.1-3.6s-1.1-.3-3.6 1.4a12.4 12.4 0 0 0-6.5 0C6 1 5 1.3 5 1.3a4.7 4.7 0 0 0-.1 3.6A5 5 0 0 0 3.5 8.5c0 5.1 3 6.3 6 6.6a3 3 0 0 0-.9 2.4V21\"/>",
  game: "<rect x=\"2.5\" y=\"6.5\" width=\"19\" height=\"11\" rx=\"3.5\"/><path d=\"M7 10.5v3M5.5 12h3\"/><circle cx=\"15.5\" cy=\"11\" r=\".9\"/><circle cx=\"17.8\" cy=\"13.2\" r=\".9\"/>",
  robot: "<rect x=\"5\" y=\"8\" width=\"14\" height=\"11\" rx=\"3\"/><path d=\"M12 5v3M3 12.5v3M21 12.5v3\"/><circle cx=\"12\" cy=\"4\" r=\"1\"/><circle cx=\"9.5\" cy=\"13\" r=\"1\"/><circle cx=\"14.5\" cy=\"13\" r=\"1\"/><path d=\"M10 16.5h4\"/>",
  lockopen: "<rect x=\"5\" y=\"11\" width=\"14\" height=\"10\" rx=\"2\"/><path d=\"M8.5 11V7.5a3.5 3.5 0 0 1 6.6-1.6\"/><path d=\"M12 15v2\"/>",
  code: "<path d=\"M9 7l-5 5 5 5M15 7l5 5-5 5\"/>",
  upload: "<path d=\"M12 15V4M7.5 8.5L12 4l4.5 4.5\"/><path d=\"M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4\"/>",
  video: "<rect x=\"2\" y=\"6\" width=\"14\" height=\"12\" rx=\"2\"/><path d=\"M16 10l6-3v10l-6-3\"/>",
  bars: "<path d=\"M4 20V10M10 20V4M16 20v-7M22 20H2\"/>",
  lock: "<rect x=\"4\" y=\"10\" width=\"16\" height=\"11\" rx=\"2\"/><path d=\"M8 10V7a4 4 0 0 1 8 0v3\"/>",
  ok: "<path d=\"M5 12l5 5 9-10\"/>",
  wait: "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>",
  search: "<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"M20 20l-4-4\"/>",
  sparkle: "<path d=\"M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z\"/>",
  shield: "<path d=\"M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z\"/><path d=\"M9 12l2 2 4-4\"/>",
  code2: "<path d=\"M8 6l-6 6 6 6M16 6l6 6-6 6\"/>",
  chat: "<path d=\"M4 5h16v11H9l-5 4z\"/>",
  briefcase: "<rect x=\"3\" y=\"7\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18\"/>",
  globe: "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18\"/>",
  chevron: "<path d=\"M7 10l5 5 5-5\"/>",
  sort: "<path d=\"M8 10l4-4 4 4M8 14l4 4 4-4\"/>",
  sortdown: "<path d=\"M8 14l4 4 4-4\"/><path d=\"M12 6v12\"/>",
  sortup: "<path d=\"M8 10l4-4 4 4\"/><path d=\"M12 6v12\"/>",
  download: "<path d=\"M12 3v12M7 10l5 5 5-5M4 20h16\"/>",
  edit: "<path d=\"M4 20h4L19 9l-4-4L4 16z\"/><path d=\"M13 7l4 4\"/>",
  plus: "<path d=\"M12 5v14M5 12h14\"/>",
  upload2: "<path d=\"M12 16V4M6 10l6-6 6 6M4 20h16\"/>",
  camera: "<path d=\"M4 8h3l2-3h6l2 3h3v12H4z\"/><circle cx=\"12\" cy=\"13\" r=\"4\"/>",
  user: "<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21c0-4 3.6-7 8-7s8 3 8 7\"/>",
  phone: "<path d=\"M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2\"/>",
  college: "<path d=\"M3 21h18M5 21V8l7-5 7 5v13\"/><path d=\"M9 21v-6h6v6\"/>",
  book: "<path d=\"M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z\"/>",
  sel: "<path d=\"M7 10l5 5 5-5\"/>",
  calendar: "<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M8 3v4M16 3v4\"/>",
  pin: "<circle cx=\"12\" cy=\"10\" r=\"3\"/><path d=\"M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z\"/>",
  at: "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1\"/>",
  lk: "<rect x=\"4\" y=\"10\" width=\"16\" height=\"11\" rx=\"2\"/><path d=\"M8 10V7a4 4 0 0 1 8 0v3\"/>",
  link: "<path d=\"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1\"/>",
  back: "<path d=\"M5 12h14M13 6l6 6-6 6\"/>",
};

export type PpIconName = keyof typeof SVG;

/** Static markup from the table above (never user content). */
export default function PpIcon({ name, className = '' }: { name: string; className?: string }) {
  return <svg className={`pg-ic${className ? ` ${className}` : ''}`} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: SVG[name] || '' }} />;
}

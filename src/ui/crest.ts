/** The game's crest (crown on a shield over crossed swords), for the title card and hub header. */
export function crestSvg(cls: string, id: string): string {
  return `
    <svg class="${cls}" viewBox="0 0 120 130" aria-hidden="true">
      <defs>
        <linearGradient id="${id}-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".5" stop-color="#f5b83d"/><stop offset="1" stop-color="#9a5d10"/></linearGradient>
        <linearGradient id="${id}-steel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e2e8f0"/><stop offset="1" stop-color="#64748b"/></linearGradient>
      </defs>
      <g stroke="#1e293b" stroke-width="1.5">
        <path d="M14 116 L103 6 L108 11 L22 120 Z" fill="url(#${id}-steel)"/>
        <path d="M106 116 L17 6 L12 11 L98 120 Z" fill="url(#${id}-steel)"/>
        <rect x="6" y="110" width="22" height="7" rx="2" transform="rotate(-50 17 113)" fill="url(#${id}-gold)"/>
        <rect x="92" y="110" width="22" height="7" rx="2" transform="rotate(50 103 113)" fill="url(#${id}-gold)"/>
      </g>
      <path d="M60 14 L98 26 V62 C98 88 80 104 60 114 C40 104 22 88 22 62 V26 Z" fill="#14213d" stroke="url(#${id}-gold)" stroke-width="5"/>
      <path d="M60 24 L89 33 V62 C89 82 76 95 60 103 C44 95 31 82 31 62 V33 Z" fill="none" stroke="rgba(245,184,61,.35)" stroke-width="1.5"/>
      <path d="M40 74 L36 48 L48 58 L60 40 L72 58 L84 48 L80 74 Z" fill="url(#${id}-gold)" stroke="#5c3a08" stroke-width="1.5"/>
      <rect x="39" y="76" width="42" height="7" rx="2" fill="url(#${id}-gold)" stroke="#5c3a08" stroke-width="1.5"/>
      <circle cx="60" cy="40" r="3.5" fill="#fde68a"/><circle cx="36" cy="48" r="3" fill="#fde68a"/><circle cx="84" cy="48" r="3" fill="#fde68a"/>
      <circle cx="60" cy="66" r="4" fill="#ef4444" stroke="#7f1d1d"/>
    </svg>`;
}

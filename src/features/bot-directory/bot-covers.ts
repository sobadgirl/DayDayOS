const COVERS: readonly string[] = [
  // 0: Warm apricot & coral glass ribbons
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="g0" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FFE4CC"/><stop offset="50%" stop-color="#FDB892"/><stop offset="100%" stop-color="#F28B66"/></linearGradient>
      <radialGradient id="r0" cx="78%" cy="28%" r="55%"><stop offset="0%" stop-color="#FFF5EA" stop-opacity=".85"/><stop offset="100%" stop-color="#FFF5EA" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="400" height="180" fill="url(#g0)"/>
    <path d="M-20 140 C 80 60, 210 170, 420 55 L 420 190 L -20 190 Z" fill="#FFFFFF" fill-opacity=".22"/>
    <path d="M40 -20 C 140 90, 290 20, 420 120 L 420 -20 Z" fill="#E85D2A" fill-opacity=".18"/>
    <circle cx="315" cy="52" r="56" fill="url(#r0)"/>
    <circle cx="95" cy="48" r="26" fill="#FFFFFF" fill-opacity=".25"/>
  </svg>`,
  // 1: Sky & periwinkle soft waves
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#DCEBFF"/><stop offset="55%" stop-color="#A8C7FA"/><stop offset="100%" stop-color="#7B9DF2"/></linearGradient>
      <radialGradient id="r1" cx="72%" cy="32%" r="50%"><stop offset="0%" stop-color="#FFFFFF" stop-opacity=".8"/><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="400" height="180" fill="url(#g1)"/>
    <path d="M-20 110 Q 110 35, 230 115 T 420 85 L 420 190 L -20 190 Z" fill="#FFFFFF" fill-opacity=".26"/>
    <circle cx="290" cy="56" r="64" fill="url(#r1)"/>
    <circle cx="72" cy="128" r="38" fill="#4B6FD9" fill-opacity=".16"/>
  </svg>`,
  // 2: Sage & mint layered hills
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#DFF5EA"/><stop offset="52%" stop-color="#9EDAC0"/><stop offset="100%" stop-color="#60B896"/></linearGradient>
      <radialGradient id="r2" cx="25%" cy="30%" r="55%"><stop offset="0%" stop-color="#FFFFFF" stop-opacity=".75"/><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="400" height="180" fill="url(#g2)"/>
    <path d="M-10 135 C 90 70, 210 140, 410 65 L 410 190 L -10 190 Z" fill="#FFFFFF" fill-opacity=".25"/>
    <path d="M120 180 C 200 95, 310 130, 420 90 L 420 190 Z" fill="#1F8A65" fill-opacity=".15"/>
    <circle cx="105" cy="52" r="54" fill="url(#r2)"/>
    <circle cx="328" cy="48" r="24" fill="#FFFFFF" fill-opacity=".3"/>
  </svg>`,
  // 3: Lavender & rose quartz
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="g3" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#EFE4FF"/><stop offset="50%" stop-color="#CBB3FA"/><stop offset="100%" stop-color="#E6A4C4"/></linearGradient>
      <radialGradient id="r3" cx="80%" cy="25%" r="52%"><stop offset="0%" stop-color="#FFF7FD" stop-opacity=".85"/><stop offset="100%" stop-color="#FFF7FD" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="400" height="180" fill="url(#g3)"/>
    <path d="M-20 95 C 90 155, 220 45, 420 115 L 420 190 L -20 190 Z" fill="#FFFFFF" fill-opacity=".24"/>
    <circle cx="320" cy="46" r="58" fill="url(#r3)"/>
    <circle cx="145" cy="42" r="30" fill="#7D56D9" fill-opacity=".14"/>
  </svg>`,
  // 4: Warm sand & amber glow
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="g4" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FFF1D6"/><stop offset="55%" stop-color="#F7CF8A"/><stop offset="100%" stop-color="#E5A25D"/></linearGradient>
      <radialGradient id="r4" cx="70%" cy="35%" r="55%"><stop offset="0%" stop-color="#FFFDF5" stop-opacity=".8"/><stop offset="100%" stop-color="#FFFDF5" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="400" height="180" fill="url(#g4)"/>
    <path d="M-20 130 Q 125 55, 255 125 T 420 75 L 420 190 L -20 190 Z" fill="#FFFFFF" fill-opacity=".25"/>
    <circle cx="285" cy="60" r="60" fill="url(#r4)"/>
    <circle cx="78" cy="54" r="22" fill="#D47420" fill-opacity=".14"/>
  </svg>`,
]

function hashId(value: string): number {
  let hash = 0
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) >>> 0
  return hash
}

export function defaultBotCoverUrl(botId: string): string {
  const svg = COVERS[hashId(botId) % COVERS.length]
  return `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}")`
}

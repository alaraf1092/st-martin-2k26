/** Original illustration of Saint Martin's Island (coconut palms, coral shore, turquoise sea). */
export function IslandArt({ className, phase = 'day' }: { className?: string; phase?: 'day' | 'dusk' }) {
  const sky = phase === 'dusk' ? ['#173650', '#E8505B'] : ['#0A1F33', '#1A8F84'];
  return (
    <svg viewBox="0 0 800 360" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden>
      <defs>
        <linearGradient id="ia-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={sky[0]} /><stop offset="1" stopColor={sky[1]} /></linearGradient>
        <linearGradient id="ia-sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2BC4B4" /><stop offset="1" stopColor="#0E6E68" /></linearGradient>
      </defs>
      <rect width="800" height="360" fill="url(#ia-sky)" />
      <circle cx="590" cy="150" r="70" fill="#F5B83D" opacity=".95" />
      <circle cx="590" cy="150" r="104" fill="#F5B83D" opacity=".12" />
      <path d="M0 236c90-14 170-12 250 0s160 14 250 2 200-14 300-2v124H0z" fill="url(#ia-sea)" />
      <g className="animate-tide" opacity=".55" stroke="#D8F5F1" strokeWidth="3" fill="none" strokeLinecap="round">
        <path d="M40 268c30-8 60-8 90 0M300 290c40-9 80-9 120 0M560 262c26-7 52-7 78 0M650 312c34-8 68-8 102 0M140 320c30-6 60-6 90 0" />
      </g>
      <path d="M60 246c40-22 120-30 210-22 50 5 80 14 100 24-80 8-210 10-310-2z" fill="#E8DAC0" />
      <g fill="#06141F">
        <path d="M168 238c2-46 10-84 30-118" stroke="#06141F" strokeWidth="7" strokeLinecap="round" fill="none" />
        <path d="M198 120c-22-18-54-20-80-4 26 0 46 8 62 24M198 120c-6-28-28-46-56-50 18 13 28 30 32 50M198 120c20-19 48-23 74-11-24 3-44 13-58 27M198 120c24-4 46 6 62 28-20-10-42-13-62-9" />
        <path d="M246 236c-4-34 0-62 14-90" stroke="#06141F" strokeWidth="6" strokeLinecap="round" fill="none" />
        <path d="M260 146c-16-14-40-16-60-4 20 0 34 6 46 18M260 146c16-15 38-17 58-8-18 2-34 10-44 21M260 146c-2-22 10-38 30-46-10 12-16 26-16 42" />
      </g>
      <path d="M470 252l40-3 6 8h-52z" fill="#E8DAC0" />
      <path d="M486 249v-26l18 22z" fill="#D8F5F1" opacity=".9" />
    </svg>
  );
}

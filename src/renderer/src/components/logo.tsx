// Знак AutopIlot — кольцо-стрелка цикла вокруг подсказки терминала >_: агент пишет код по кругу.
// Кольцо янтарное, как на иконке приложения, подсказка — чернилами палитры, чтобы знак жил в обеих темах
// (полная плитка — resources/brand/autopilot-icon.svg)
export function AutopilotMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="shrink-0">
      <defs>
        <linearGradient id="autopilot-loop" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffc94d" />
          <stop offset="1" stopColor="#ff6a2b" />
        </linearGradient>
      </defs>
      <path d="M55.3 24.9 A24 24 0 1 1 35.6 8.3" fill="none" stroke="url(#autopilot-loop)" strokeWidth="6.5" strokeLinecap="round" />
      <path d="M45 10 L33 2 L32 18 Z" fill="#ffb347" stroke="#ffb347" strokeWidth="2" strokeLinejoin="round" />
      <path d="M22 25 L30 32 L22 39" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" className="text-text" />
      <path d="M34 40 H42" fill="none" stroke="#3fd6a0" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

// A и заглавная I выделены цветом кольца: в имени автопилота спрятан AI
export function AutopilotWordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <AutopilotMark />
      <span className="text-[15px] font-semibold tracking-[-0.01em]" aria-label="AutopIlot">
        <span className="text-[#ff8a2a]">A</span>utop<span className="text-[#ff8a2a]">I</span>lot
      </span>
    </span>
  );
}

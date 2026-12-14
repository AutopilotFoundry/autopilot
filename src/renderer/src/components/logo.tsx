// Знак Autopilot — буква A носом вверх, вместо перекладины второй шеврон набора высоты: цикл ведёт проект вверх
// итерация за итерацией. Чёрный знак на огненной плитке, как на иконке приложения (resources/brand/autopilot-icon.svg)
export function AutopilotMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden className="shrink-0">
      <defs>
        <linearGradient id="autopilot-fire" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff9a3c" />
          <stop offset="1" stopColor="#e0400a" />
        </linearGradient>
      </defs>
      <rect width="100" height="100" rx="24" fill="url(#autopilot-fire)" />
      <path d="M50 14 L86 84 L69 84 L50 46 L31 84 L14 84 Z" fill="#0a0a0d" />
      <path
        d="M41 79 L50 70 L59 79"
        fill="none"
        stroke="#0a0a0d"
        strokeWidth="7"
        strokeLinecap="square"
        strokeOpacity="0.45"
      />
    </svg>
  );
}

// A и I выделены огненным цветом знака: в имени автопилота спрятан AI. Имя набрано капсом с разрядкой —
// заметно в шапке панели, но по высоте не больше знака рядом
export function AutopilotWordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <AutopilotMark size={28} />
      <span
        className="text-[18px] leading-none font-bold tracking-[0.08em] uppercase"
        aria-label="Autopilot">
        <span className="text-[#ff8a2a]">A</span>utop<span className="text-[#ff8a2a]">i</span>lot
      </span>
    </span>
  );
}

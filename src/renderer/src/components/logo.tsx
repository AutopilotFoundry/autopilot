// Знак Autopilot — буква A носом вверх, вместо перекладины второй шеврон набора высоты: цикл ведёт проект вверх
// итерация за итерацией. Цвета берутся из темы (--brand-*): изумрудная плитка с серебряной буквой, в огненной
// теме — огонь с чёрной, как на иконке приложения (resources/brand/autopilot-icon.svg)
export function AutopilotMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden className="shrink-0">
      <defs>
        <linearGradient id="autopilot-brand" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--brand-from)' }} />
          <stop offset="1" style={{ stopColor: 'var(--brand-to)' }} />
        </linearGradient>
      </defs>
      <rect width="100" height="100" rx="24" fill="url(#autopilot-brand)" />
      <path
        d="M50 14 L86 84 L69 84 L50 46 L31 84 L14 84 Z"
        style={{ fill: 'var(--brand-glyph)' }}
      />
      <path
        d="M41 79 L50 70 L59 79"
        fill="none"
        style={{ stroke: 'var(--brand-glyph)' }}
        strokeWidth="7"
        strokeLinecap="square"
        strokeOpacity="0.45"
      />
    </svg>
  );
}

// A и I выделены цветом знака: в имени автопилота спрятан AI. Имя набрано капсом с разрядкой —
// заметно в шапке панели, но по высоте не больше знака рядом
export function AutopilotWordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <AutopilotMark size={28} />
      <span
        className="text-[18px] leading-none font-bold tracking-[0.08em] uppercase"
        aria-label="Autopilot">
        <span className="text-(--brand-letter)">A</span>utop
        <span className="text-(--brand-letter)">i</span>lot
      </span>
    </span>
  );
}

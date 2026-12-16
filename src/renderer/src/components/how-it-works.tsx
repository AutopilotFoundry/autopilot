import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';

// Объяснение процесса целиком по шагам на одном примере, свёрнутое под ссылкой: открывается, когда возникает вопрос,
// и не удлиняет экран. Открытый блок запоминается в этом окне по ключу
export function HowItWorks({
  storageKey,
  title,
  steps,
  note,
}: {
  storageKey: string;
  title: string;
  steps: string[];
  note?: string;
}) {
  const id = useId();
  const key = `how-it-works:${storageKey}`;
  const [open, setOpen] = useState(() => readOpen(key));
  const toggle = (): void => {
    setOpen(!open);
    writeOpen(key, !open);
  };
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-body`}
        onClick={toggle}
        className="inline-flex w-fit items-center gap-1 text-[12.5px] text-ink hover:underline">
        {title}
        <ChevronDown
          className={`size-3.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>
      {open ? (
        <div
          id={`${id}-body`}
          className="flex max-w-[72ch] flex-col gap-2 rounded-lg border border-line bg-sunken/60 px-4 py-3">
          <ol className="flex flex-col gap-1.5">
            {steps.map((step, index) => (
              <li key={index} className="flex gap-2.5 text-[12.5px] leading-relaxed text-text-2">
                <span className="w-4 shrink-0 text-right font-mono text-text-3 tabular">
                  {index + 1}
                </span>
                <span className="min-w-0">{step}</span>
              </li>
            ))}
          </ol>
          {note ? (
            <p className="border-t border-line pt-2 text-[12.5px] leading-relaxed text-text-3">
              {note}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// Хранилище окна может быть недоступно (приватный режим, запрет): блок тогда просто свёрнут
function readOpen(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeOpen(key: string, open: boolean): void {
  try {
    if (open) window.localStorage.setItem(key, '1');
    else window.localStorage.removeItem(key);
  } catch {
    // Не запомнилось — в следующий раз блок свернётся
  }
}

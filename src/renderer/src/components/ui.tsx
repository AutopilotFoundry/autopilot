import { LoaderCircle, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { forwardRef, useRef, useState } from 'react';
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-ink text-ink-text hover:brightness-110 active:brightness-95 shadow-card',
  secondary:
    'bg-raised text-text border border-line hover:border-line-strong hover:bg-surface active:bg-sunken',
  ghost: 'text-text-2 hover:text-text hover:bg-raised active:bg-sunken',
  danger: 'bg-fail text-white hover:brightness-110 active:brightness-95 shadow-card',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  icon?: LucideIcon;
  busy?: boolean;
  size?: 'md' | 'sm';
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    icon: Icon,
    busy = false,
    size = 'md',
    className = '',
    children,
    disabled,
    type = 'button',
    ...rest
  },
  ref,
) {
  const sizing = size === 'sm' ? 'h-7 px-2.5 text-[13px] gap-1.5' : 'h-9 px-3.5 gap-2';
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`inline-flex shrink-0 items-center justify-center rounded-md font-medium whitespace-nowrap transition-[background-color,border-color,filter,color] duration-150 disabled:pointer-events-none disabled:opacity-45 ${sizing} ${VARIANTS[variant]} ${className}`}
      {...rest}>
      {busy ? (
        <LoaderCircle className="size-4 animate-spin" aria-hidden />
      ) : Icon ? (
        <Icon className="size-4" aria-hidden />
      ) : null}
      {children}
    </button>
  );
});

export function IconButton({
  icon: Icon,
  label,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex size-8 items-center justify-center rounded-md text-text-2 transition-colors duration-150 hover:bg-raised hover:text-text disabled:opacity-40 ${className}`}
      {...rest}>
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

const FIELD =
  'w-full rounded-md border border-line bg-raised px-3 text-text placeholder:text-text-3 transition-colors duration-150 hover:border-line-strong focus:border-ink focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-ink/25 disabled:opacity-50 aria-[invalid=true]:border-fail';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className = '', ...rest }, ref) {
    return <input ref={ref} className={`${FIELD} h-9 ${className}`} {...rest} />;
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className = '', ...rest }, ref) {
  return <textarea ref={ref} className={`${FIELD} py-2 leading-relaxed ${className}`} {...rest} />;
});

export function Select({
  className = '',
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`${FIELD} h-9 appearance-none bg-[length:16px] bg-[right_10px_center] bg-no-repeat pr-9 ${className}`}
      style={{ backgroundImage: CHEVRON }}
      {...rest}>
      {children}
    </select>
  );
}

const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  action,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  htmlFor?: string;
  // Действие у подписи поля: например, «Сгенерировать с ИИ»
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={htmlFor} className="text-[13.5px] font-medium text-text">
          {label}
        </label>
        {action}
      </div>
      {children}
      {error ? (
        <p className="text-[12.5px] leading-relaxed text-fail">{error}</p>
      ) : hint ? (
        <p className="max-w-[60ch] text-[12.5px] leading-relaxed text-text-3">{hint}</p>
      ) : null}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  id,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description?: string;
  id: string;
}) {
  return (
    // Переключает только сам тумблер: текст рядом можно выделять и копировать, не меняя настройку
    <div className="flex items-start justify-between gap-6">
      <div className="flex flex-col gap-1">
        <span id={`${id}-label`} className="text-[13.5px] font-medium">
          {label}
        </span>
        {description ? (
          <span
            id={`${id}-about`}
            className="max-w-[72ch] text-[12.5px] leading-relaxed text-text-3">
            {description}
          </span>
        ) : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-about` : undefined}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors duration-150 disabled:cursor-not-allowed ${checked ? 'bg-ink' : 'bg-line-strong'}`}>
        <span
          className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${checked ? 'translate-x-4' : ''}`}
        />
      </button>
    </div>
  );
}

export function Banner({
  tone,
  title,
  children,
  action,
}: {
  tone: 'fail' | 'warn' | 'info';
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const tones = {
    fail: 'border-fail/35 bg-fail-soft',
    warn: 'border-warn/35 bg-warn-soft',
    info: 'border-ink/30 bg-ink-soft',
  };
  const titleTone = { fail: 'text-fail', warn: 'text-warn', info: 'text-ink' };
  return (
    <div
      role={tone === 'fail' ? 'alert' : 'status'}
      className={`flex items-start gap-4 rounded-lg border px-4 py-3 ${tones[tone]}`}>
      <div className="min-w-0 flex-1">
        <p className={`text-[13.5px] font-semibold ${titleTone[tone]}`}>{title}</p>
        {children ? (
          <div className="mt-0.5 text-[13px] leading-relaxed text-text-2">{children}</div>
        ) : null}
      </div>
      {action}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-line bg-sunken px-1.5 font-mono text-[11px] text-text-2">
      {children}
    </kbd>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-4">
      <h2 className="text-[15px] font-semibold tracking-[-0.005em]">{children}</h2>
      {aside}
    </div>
  );
}

// Линованная строка показаний прибора: ровная сетка ячеек, на узком окне переносится целыми ячейками
export function Readouts({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] border-t border-l border-line text-[13px]">
      {children}
    </dl>
  );
}

export function Readout({
  label,
  value,
  mark,
  warn = false,
}: {
  label: string;
  value: string;
  mark?: ReactNode;
  warn?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-baseline gap-2 border-r border-b border-line px-4 py-3">
      {mark ? <span className="self-center">{mark}</span> : null}
      <dd className={`font-mono text-[16px] font-semibold tabular ${warn ? 'text-warn' : ''}`}>
        {value}
      </dd>
      <dt className="min-w-0 truncate text-text-3">{label}</dt>
    </div>
  );
}

// Выбор одного варианта карточками: название и что он значит на деле
export function ChoiceCards<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  // disabled — вариант виден, но выбрать его нельзя: about объясняет почему
  options: { value: T; title: string; about: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      className={`grid gap-2 ${options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}
      role="radiogroup"
      aria-label={label}>
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
          className="flex flex-col gap-1 rounded-lg border border-line bg-raised px-4 py-3 text-left transition-colors hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line aria-checked:border-ink aria-checked:bg-ink-soft">
          <span className="text-[13.5px] font-semibold">{option.title}</span>
          <span className="text-[12px] leading-snug text-text-3">{option.about}</span>
        </button>
      ))}
    </div>
  );
}

// Список значений таблетками: каждое — отдельный элемент с крестиком. Enter, запятая или пробел добавляют набранное,
// Backspace в пустом поле убирает последнее, уход из поля тоже добавляет. Неподходящее по pattern не добавляется и
// подсвечивает поле, повтор пропускается
export function ChipsInput({
  id,
  value,
  pattern,
  placeholder,
  removeLabel,
  onChange,
}: {
  id: string;
  value: string[];
  pattern: RegExp;
  placeholder: string;
  // Подпись крестика для чтения с экрана: «Убрать {{item}}»
  removeLabel: (item: string) => string;
  onChange: (items: string[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);
  const add = (raw: string): void => {
    const items = raw
      .split(/[\s,]+/)
      .map(item => item.replace(/^[[#]+|]+$/g, '').trim())
      .filter(item => item.length > 0);
    if (items.length === 0) {
      setDraft('');
      return;
    }
    const bad = items.filter(item => !pattern.test(item));
    const fresh = items.filter(item => pattern.test(item) && !value.includes(item));
    if (fresh.length > 0) onChange([...value, ...new Set(fresh)]);
    setInvalid(bad.length > 0);
    setDraft(bad.join(' '));
  };
  return (
    <div
      onClick={() => input.current?.focus()}
      aria-invalid={invalid || undefined}
      className={`${FIELD} flex min-h-9 cursor-text flex-wrap items-center gap-1.5 py-1.5 focus-within:border-ink focus-within:ring-2 focus-within:ring-ink/25`}>
      {value.map(item => (
        <span
          key={item}
          className="inline-flex items-center gap-1 rounded bg-sunken py-0.5 pr-1 pl-2 font-mono text-[12.5px]">
          {item}
          <button
            type="button"
            aria-label={removeLabel(item)}
            onClick={event => {
              event.stopPropagation();
              onChange(value.filter(entry => entry !== item));
            }}
            className="rounded p-0.5 text-text-3 hover:bg-raised hover:text-text">
            <X className="size-3" aria-hidden />
          </button>
        </span>
      ))}
      <input
        ref={input}
        id={id}
        value={draft}
        placeholder={value.length === 0 ? placeholder : undefined}
        onChange={event => {
          setInvalid(false);
          setDraft(event.target.value);
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter' || event.key === ',' || event.key === ' ') {
            event.preventDefault();
            add(draft);
          } else if (event.key === 'Backspace' && draft === '' && value.length > 0) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => add(draft)}
        className="min-w-[8ch] flex-1 bg-transparent font-mono text-[13.5px] outline-none placeholder:text-text-3"
      />
    </div>
  );
}

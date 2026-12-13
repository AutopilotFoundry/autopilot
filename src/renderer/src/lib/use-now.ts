import { useEffect, useState } from 'react';

// Текущее время с заданным шагом: таймеры пауз и длительности идущей итерации
export function useNow(stepMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), stepMs);
    return () => window.clearInterval(timer);
  }, [stepMs]);
  return now;
}

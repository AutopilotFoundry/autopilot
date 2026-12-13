import { useEffect, useState } from 'react';

// Значение, которое меняется не чаще задержки: поиск не отправляет запрос на каждую букву
export function useDebounced<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

import { Link, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';

// Ссылка на задачу бэклога: открывает окно задачи поверх текущего экрана проекта (?task=), экран остаётся
export function TaskLink({
  itemId,
  className,
  title,
  children,
}: {
  itemId: string;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <Link
      to="."
      search={(prev: Record<string, unknown>) => ({ ...prev, task: itemId })}
      className={className}
      title={title}>
      {children}
    </Link>
  );
}

// Открыть или закрыть окно задачи на текущем экране; без записи в историю, чтобы «назад» не открывал окна снова
export function useOpenTask(): (itemId: string | null) => void {
  const navigate = useNavigate();
  return itemId =>
    void navigate({
      to: '.',
      search: (prev: Record<string, unknown>) => ({ ...prev, task: itemId ?? undefined }),
      replace: true,
    });
}

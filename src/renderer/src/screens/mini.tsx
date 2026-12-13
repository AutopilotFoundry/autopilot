import { CircleStop, Maximize2, Play } from 'lucide-react';

import { OutcomeMark, PhaseDot } from '../components/marks';
import { call } from '../lib/api';
import { duration, time } from '../lib/format';
import { useProjects } from '../lib/queries';
import { useNow } from '../lib/use-now';
import { OUTCOME, PHASE, TONE_TEXT } from '../lib/vocabulary';

// Мини-окно: состояние всех циклов в одну строку на проект, запуск и мягкий стоп без большого окна
export function MiniScreen() {
  const projects = useProjects();
  const now = useNow(1000);
  return (
    <div className="flex h-full flex-col bg-housing">
      <div className="drag flex h-9 shrink-0 items-center justify-end px-2">
        <button
          type="button"
          onClick={() => void call('app.toggleMini', null)}
          className="no-drag inline-flex size-6 items-center justify-center rounded text-text-3 hover:bg-raised hover:text-text"
          aria-label="Закрыть мини-окно"
          title="Закрыть мини-окно">
          <Maximize2 className="size-3.5" aria-hidden />
        </button>
      </div>
      <ul className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-2">
        {projects.data?.map(project => {
          const status = project.status;
          const meta = PHASE[status.phase];
          const running = status.phase !== 'stopped';
          const last = project.lastIteration;
          return (
            <li key={project.id} className="border-b border-line px-1 py-2 last:border-b-0">
              <div className="flex items-center gap-2">
                <PhaseDot phase={status.phase} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                  {project.name}
                </span>
                <span className={`shrink-0 text-[11.5px] ${TONE_TEXT[meta.tone]}`}>
                  {meta.label}
                </span>
                {running ? (
                  <button
                    type="button"
                    disabled={status.stopRequested}
                    onClick={() => void call('loop.stop', { projectId: project.id, mode: 'soft' })}
                    className="inline-flex size-6 items-center justify-center rounded text-text-3 hover:bg-raised hover:text-text disabled:opacity-40"
                    aria-label="Остановить после итерации"
                    title="Остановить после итерации">
                    <CircleStop className="size-3.5" aria-hidden />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={project.configError !== null}
                    onClick={() =>
                      void call('loop.start', { projectId: project.id, allowDirty: false })
                    }
                    className="inline-flex size-6 items-center justify-center rounded text-text-3 hover:bg-raised hover:text-text disabled:opacity-40"
                    aria-label="Запустить цикл"
                    title="Запустить цикл">
                    <Play className="size-3.5" aria-hidden />
                  </button>
                )}
              </div>
              <p className="mt-0.5 flex min-w-0 items-center gap-1.5 pl-[18px] text-[11.5px] text-text-2">
                {running ? (
                  <>
                    {status.iteration ? (
                      <span className="shrink-0 font-mono text-text-3">№{status.iteration}</span>
                    ) : null}
                    <span className="min-w-0 truncate" title={status.task ?? undefined}>
                      {status.task ?? 'планирование'}
                    </span>
                    {status.startedAt ? (
                      <span className="shrink-0 font-mono text-text-3">
                        {duration(now - new Date(status.startedAt).getTime())}
                      </span>
                    ) : null}
                  </>
                ) : last ? (
                  <>
                    <OutcomeMark outcome={last.outcome} size={9} />
                    <span className="shrink-0 font-mono text-text-3">№{last.number}</span>
                    <span className="shrink-0">{OUTCOME[last.outcome].label}</span>
                    <span className="shrink-0 font-mono text-text-3">
                      {time(last.finishedAt ?? last.startedAt)}
                    </span>
                    <span className="min-w-0 truncate text-text-3">
                      · {project.openTasks} в бэклоге
                    </span>
                  </>
                ) : (
                  <span className="text-text-3">итераций не было</span>
                )}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

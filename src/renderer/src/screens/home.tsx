import { Link } from '@tanstack/react-router';
import { CheckCircle2, Circle, FolderInput, Plus } from 'lucide-react';
import { Trans } from 'react-i18next';

import type { ProjectSummary } from '@shared/api';

import { DayStrip } from '../components/day-strip';
import { LoadMore, useRevealed } from '../components/infinite-list';
import { OutcomeMark, PhaseDot } from '../components/marks';
import { ScreenHeader } from '../components/shell';
import { Banner, Button } from '../components/ui';
import { errorText } from '../lib/api';
import { dateTime, shortPath } from '../lib/format';
import { t } from '../lib/i18n';
import {
  keys,
  useAction,
  useEnvironment,
  useIterations,
  useProjects,
  useSettings,
} from '../lib/queries';
import { useNow } from '../lib/use-now';
import { MOD_LABEL } from '../lib/use-shortcuts';
import { outcomeMeta, phaseMeta, TONE_TEXT } from '../lib/vocabulary';

export function HomeScreen() {
  const projects = useProjects();
  const environment = useEnvironment();
  const list = projects.data ?? [];
  const revealed = useRevealed(list);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScreenHeader
        title={t('home:title')}
        subtitle={
          list.length > 0
            ? t('home:running', {
                active: list.filter(project => project.status.phase !== 'stopped').length,
                total: list.length,
              })
            : undefined
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[1100px] flex-col gap-6 px-8 py-7">
          {environment.data && environment.data.agents.every(agent => agent.version === null) ? (
            <Banner tone="warn" title={t('home:noAgentTitle')}>
              <Trans
                t={t}
                i18nKey="home:noAgent"
                components={{ settings: <Link to="/settings" className="text-ink underline" /> }}
              />
            </Banner>
          ) : null}
          {projects.isError ? (
            <Banner tone="fail" title={t('home:loadFailed')}>
              {errorText(projects.error)}
            </Banner>
          ) : null}
          <Onboarding projects={list.length} />
          {projects.isSuccess && list.length === 0 ? <Welcome /> : null}
          {list.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {revealed.visible.map(project => (
                <li key={project.id}>
                  <ProjectRow project={project} />
                </li>
              ))}
            </ul>
          ) : null}
          {list.length > 0 ? <LoadMore hasMore={revealed.hasMore} onMore={revealed.more} /> : null}
        </div>
      </div>
    </div>
  );
}

function Welcome() {
  return (
    <div className="flex flex-col gap-6 py-6">
      <div className="max-w-[60ch]">
        <h2 className="text-[20px] font-semibold tracking-[-0.015em]">{t('home:welcomeTitle')}</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-text-2">{t('home:welcome')}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Link
          to="/new"
          className="group flex flex-col gap-2 rounded-lg border border-line bg-raised p-5 shadow-card transition-colors hover:border-ink">
          <Plus className="size-5 text-ink" aria-hidden />
          <span className="text-[15px] font-semibold">{t('home:newProject')}</span>
          <span className="text-[13px] leading-relaxed text-text-2">
            {t('home:newProjectAbout')}
          </span>
        </Link>
        <Link
          to="/import"
          className="group flex flex-col gap-2 rounded-lg border border-line bg-raised p-5 shadow-card transition-colors hover:border-ink">
          <FolderInput className="size-5 text-ink" aria-hidden />
          <span className="text-[15px] font-semibold">{t('home:import')}</span>
          <span className="text-[13px] leading-relaxed text-text-2">{t('home:importAbout')}</span>
        </Link>
      </div>
    </div>
  );
}

// Первый запуск: что нужно, чтобы цикл заработал. Скрывается кнопкой и больше не показывается
function Onboarding({ projects }: { projects: number }) {
  const settings = useSettings();
  const environment = useEnvironment();
  const save = useAction('app.updateSettings', () => [keys.settings]);
  if (!settings.data || settings.data.onboarded || !environment.data) return null;
  const agent = environment.data.agents.find(item => item.version !== null);
  const steps = [
    {
      done: agent !== undefined,
      title: agent
        ? t('home:onboarding.agentFound', { version: agent.version })
        : t('home:onboarding.installAgent'),
      action: agent ? null : { to: '/settings' as const, label: t('home:onboarding.agentPaths') },
    },
    {
      done: environment.data.gitVersion !== null,
      title: environment.data.gitVersion
        ? t('home:onboarding.git', { version: environment.data.gitVersion })
        : t('home:onboarding.installGit'),
      action: null,
    },
    {
      done: projects > 0,
      title: projects > 0 ? t('home:onboarding.projectReady') : t('home:onboarding.addProject'),
      action: projects > 0 ? null : { to: '/new' as const, label: t('home:onboarding.newProject') },
    },
  ];
  if (steps.every(step => step.done)) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-line px-4 py-2.5 text-[13px] text-text-2">
        <CheckCircle2 className="size-4 text-ok" aria-hidden />
        {t('home:onboarding.allDone')}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          busy={save.isPending}
          onClick={() => save.mutate({ ...settings.data, onboarded: true })}>
          {t('home:onboarding.hide')}
        </Button>
      </div>
    );
  }
  return (
    <section
      aria-labelledby="onboarding-title"
      className="rounded-lg border border-ink/30 bg-ink-soft/50 p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="onboarding-title" className="text-[15px] font-semibold">
            {t('home:onboarding.title')}
          </h2>
          <p className="mt-0.5 text-[13px] text-text-2">{t('home:onboarding.about')}</p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          busy={save.isPending}
          onClick={() => save.mutate({ ...settings.data, onboarded: true })}>
          {t('home:onboarding.hide')}
        </Button>
      </div>
      <ol className="mt-4 flex flex-col gap-2.5">
        {steps.map(step => (
          <li key={step.title} className="flex items-center gap-3 text-[13.5px]">
            {step.done ? (
              <CheckCircle2 className="size-4.5 text-ok" aria-label={t('home:onboarding.done')} />
            ) : (
              <Circle className="size-4.5 text-text-3" aria-label={t('home:onboarding.notDone')} />
            )}
            <span className={step.done ? 'text-text-2' : 'font-medium'}>{step.title}</span>
            {step.action ? (
              <Link to={step.action.to} className="text-[13px] text-ink hover:underline">
                {step.action.label}
              </Link>
            ) : null}
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[12.5px] text-text-3">
        {t('home:onboarding.next', { shortcut: `${MOD_LABEL}K` })}
      </p>
    </section>
  );
}

// Строка проекта: имя, состояние цикла, сутки работы лентой и последний итог
function ProjectRow({ project }: { project: ProjectSummary }) {
  const iterations = useIterations(project.id);
  const now = useNow(60_000);
  const phase = phaseMeta(project.status.phase);
  const last = project.lastIteration;
  return (
    <Link
      to="/projects/$projectId"
      params={{ projectId: project.id }}
      className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,0.8fr)_minmax(0,1.4fr)_minmax(0,1fr)] items-center gap-6 rounded-lg border border-line bg-raised px-5 py-4 shadow-card transition-colors hover:border-line-strong max-lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] max-lg:gap-y-3">
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold">{project.name}</p>
        <p className="truncate font-mono text-[12px] text-text-3">{shortPath(project.rootDir)}</p>
      </div>
      <div className="flex min-w-0 items-center gap-2.5">
        <PhaseDot phase={project.status.phase} />
        <span className={`truncate text-[13.5px] font-medium ${TONE_TEXT[phase.tone]}`}>
          {phase.label}
        </span>
        {project.status.iteration ? (
          <span className="font-mono text-[12.5px] text-text-3">
            {t('ui:number', { number: project.status.iteration })}
          </span>
        ) : null}
      </div>
      <DayStrip iterations={iterations.data ?? []} now={now} />
      <div className="min-w-0 text-[12.5px] text-text-2">
        {last ? (
          <p className="flex items-center gap-2">
            <OutcomeMark outcome={last.outcome} />
            <span className="truncate">
              {outcomeMeta(last.outcome).label} · {dateTime(last.finishedAt ?? last.startedAt)}
            </span>
          </p>
        ) : (
          <p className="text-text-3">{t('home:card.none')}</p>
        )}
        <p className="mt-0.5 truncate text-text-3">
          {project.configError ? (
            <span className="text-fail">{t('home:card.configBroken')}</span>
          ) : (
            t('home:card.tasks', { count: project.openTasks })
          )}
        </p>
      </div>
    </Link>
  );
}

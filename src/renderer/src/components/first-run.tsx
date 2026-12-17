import type { ProjectDetails } from '@shared/api';
import { taskAuthor } from '@shared/project-config';
import { workStyleOf } from '@shared/work-style';

import { t } from '../lib/i18n';

import { presetOf } from './settings-extras';

interface Row {
  label: string;
  value: string;
  warn: boolean;
}

// Сводка перед первым запуском цикла: то, что решает, что цикл сделает и сколько потратит. Предупреждения — то,
// что человек обычно забывает до первого ночного запуска
export function FirstRunChecklist({ project }: { project: ProjectDetails }) {
  const { config } = project;
  if (!config) return null;
  const style = workStyleOf(config);
  const mode = presetOf(config);
  const checks = config.repos.reduce((sum, repo) => sum + repo.checks.length, 0);
  const rows: Row[] = [
    {
      label: t('ui:firstRun.style'),
      value: style ? t(`ui:workStyle.${style}.name`) : t('ui:firstRun.styleCustom'),
      warn: false,
    },
    {
      label: t('ui:firstRun.mode'),
      value: mode ? t(`ui:presets.${mode}.name`) : t('ui:firstRun.modeCustom'),
      warn: false,
    },
    {
      label: t('ui:firstRun.checks'),
      value: checks > 0 ? String(checks) : t('ui:firstRun.checksMissing'),
      warn: checks === 0,
    },
    {
      label: t('ui:firstRun.backlog'),
      value:
        project.openTasks > 0
          ? String(project.openTasks)
          : taskAuthor(config.workflow) === 'human'
            ? t('ui:firstRun.backlogEmptyHuman')
            : t('ui:firstRun.backlogEmpty'),
      warn: project.openTasks === 0 && taskAuthor(config.workflow) === 'human',
    },
    // Окружение слотов важно, только когда слотов несколько
    ...(config.parallel.slots > 1
      ? [
          {
            label: t('ui:firstRun.environment'),
            value: config.parallel.start.trim()
              ? t('ui:firstRun.environmentSet')
              : t('ui:firstRun.environmentMissing'),
            warn: !config.parallel.start.trim(),
          },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-3">
      <p className="leading-relaxed text-text-2">{t('ui:firstRun.about')}</p>
      <dl className="flex flex-col divide-y divide-line rounded-lg border border-line">
        {rows.map(row => (
          <div key={row.label} className="flex items-baseline justify-between gap-3 px-3 py-2">
            <dt className="text-text-2">{row.label}</dt>
            <dd className={`text-right font-medium ${row.warn ? 'text-warn' : 'text-text'}`}>
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

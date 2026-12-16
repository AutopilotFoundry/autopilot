import type { legacy as en } from '../en/legacy';
import type { Translation } from '../translation';

export const legacy = {
  pickSource: 'Папка старого цикла (с loop.bash)',
  pickRoot: 'Корень проекта',
  title: 'Перенести старый цикл',
  subtitle: 'Копия настроек, промптов, файлов и истории из папки с loop.bash',
  untouched: 'Старый цикл не трогается',
  untouchedAbout:
    'Его папка только читается. Если loop.bash сейчас работает, пусть работает: пульт откажется запускать перенесённый проект, пока старый цикл жив.',
  source: 'Папка старого цикла',
  sourceHint: 'Та, где лежат loop.bash, prompt.md и backlog.md',
  choose: 'Выбрать',
  root: 'Корень проекта',
  rootHint: 'Папка, внутри которой лежат все репозитории; файлы цикла появятся в ней в .autopilot',
  preview: 'Показать, что переедет',
  readFailed: 'Не получилось прочитать старый цикл',
  what: 'Что переедет',
  rootLabel: 'Корень',
  workDir: 'Рабочая папка',
  repos: 'Репозитории',
  checks: '{{count}} пров.',
  models: 'Модели',
  loop: 'Цикл',
  loopSummary:
    'таймаут {{timeout}} мин · {{fails}} неудач до стопа · {{fixes}} починки · ветки {{prefix}}/…',
  files: 'Файлы',
  history: 'История',
  iterations: '{{count}} итераций из журнала, нумерация продолжится',
  failed: 'Перенос не удался',
  run: 'Перенести',
} satisfies Translation<typeof en>;

// Разделы настроек проекта по вкладкам, вкладки и разделы в них — от важного к второстепенному: экран строит из них вкладки и меню, поиск и командная палитра ищут по
// названию, описанию и ключевым словам (названия полей и то, как человек мог бы назвать настройку)

export const PROJECT_SETTINGS_TABS: { id: ProjectSettingsTab; title: string }[] = [
  { id: 'project', title: 'Проект' },
  { id: 'agents', title: 'Агенты и модели' },
  { id: 'work', title: 'Как работать' },
  { id: 'budget', title: 'Время и деньги' },
  { id: 'git', title: 'Git и доступ' },
  { id: 'more', title: 'Ещё' },
];
export const PROJECT_SETTINGS_TAB_IDS = [
  'project',
  'work',
  'agents',
  'budget',
  'git',
  'more',
] as const;
export type ProjectSettingsTab = (typeof PROJECT_SETTINGS_TAB_IDS)[number];

export interface SettingsSectionMeta {
  id: string;
  tab: ProjectSettingsTab;
  title: string;
  about: string;
  keywords: string;
}

export const PROJECT_SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  {
    id: 'general',
    tab: 'project',
    title: 'Проект',
    about: 'Название, идея и цели попадают в промпты.',
    keywords: 'название идея цели планка качества рабочая папка сгенерировать ии',
  },
  {
    id: 'repos',
    tab: 'project',
    title: 'Репозитории и проверки',
    about:
      'После каждой итерации цикл проверяет репозитории с новыми коммитами: сначала библиотеки, потом приложения.',
    keywords:
      'tsc lint eslint тесты команда проверки храповик пересборка откат библиотека приложение',
  },
  {
    id: 'mode',
    tab: 'project',
    title: 'Режим работы',
    about: 'Готовые сочетания моделей и порогов экономии. Выбор меняет модели и пороги ниже.',
    keywords: 'пресет экономный качество баланс дешево дорого',
  },
  {
    id: 'docs',
    tab: 'project',
    title: 'Документ проекта',
    about:
      'Раз в несколько задач отдельная итерация сверяет документацию с кодом, чтобы любая следующая сессия и любой агент начинали с верной картины.',
    keywords: 'claude.md agents.md readme документация оптимизировать',
  },
  {
    id: 'agent-kind',
    tab: 'agents',
    title: 'Агент',
    about: 'Кто делает задачи и кто подменяет его при лимите подписки.',
    keywords: 'claude codex opencode свой cli запасной очередь лимит подписки',
  },
  {
    id: 'models',
    tab: 'agents',
    title: 'Модели',
    about: 'Модель и усилие по видам сессий.',
    keywords: 'opus sonnet haiku усилие effort планирование починка отчет',
  },
  {
    id: 'browser',
    tab: 'agents',
    title: 'Браузер',
    about:
      'Claude in Chrome для проверки интерфейса: кому он достаётся и подключено ли расширение прямо сейчас.',
    keywords: 'chrome --chrome расширение не подключено проверить браузер ui',
  },
  {
    id: 'tags',
    tab: 'agents',
    title: 'Метки задач',
    about:
      'Метка в начале задачи, например [ui], меняет профиль, модель у любого агента очереди или включает браузер.',
    keywords: 'ui sonnet simple метка тег',
  },
  {
    id: 'subagents',
    tab: 'agents',
    title: 'Субагенты',
    about:
      'Помощники, которым агент поручает часть задачи: ревью, поиск, тесты. Модель — отдельно у каждого агента очереди.',
    keywords: 'помощник роль инструменты',
  },
  {
    id: 'agent',
    tab: 'agents',
    title: 'Окружение агента',
    about: 'Переменные окружения и дополнительные аргументы CLI агента.',
    keywords: 'env переменные окружения аргументы cli',
  },
  {
    id: 'workflow',
    tab: 'work',
    title: 'Доводка, приёмка и задачи',
    about:
      'Доводить ли возможность до конца во всех слоях, сколько наполнять, кто её принимает (продакт-менеджер с требованиями, техревью) и кто ставит новые задачи.',
    keywords:
      'приёмка приёмщик продакт менеджер pm пм требования техревью возвраты круги доработка сдача эталон критерии аспекты ui качество фича целиком от и до окно клиента интерфейс наполнение контент слои не перескакивать пустой бэклог остановка планирование не добавлять задачи охват сценарий флоу вживую по коду строгость блокирующее порог правила техревью повторный круг ставит задачи пм планирует',
  },
  {
    id: 'code-review',
    tab: 'work',
    title: 'Ревью кода',
    about:
      'Независимый ревьюер раз в несколько итераций ищет дефекты в коммитах цикла; найденное цикл исправляет первым.',
    keywords: 'ревьюер находки critical major minor как часто',
  },
  {
    id: 'focus',
    tab: 'work',
    title: 'Фокус задач',
    about:
      'Какие задачи агент заводит сам при планировании. Уже стоящие в бэклоге он делает как есть.',
    keywords: 'новые возможности доработка надежность безопасность производительность',
  },
  {
    id: 'review',
    tab: 'work',
    title: 'Проверка бэклога',
    about:
      'Дешёвая модель сверяет задачи, которые агент завёл, с фокусом, заблокированными задачами и твоими правилами.',
    keywords: 'новые задачи отклонять blocked правила проверки',
  },
  {
    id: 'memory',
    tab: 'work',
    title: 'Память цикла',
    about:
      'decisions.md и analysis.md агент дописывает каждую итерацию: старшие записи цикл сам переносит в архив.',
    keywords: 'decisions analysis архив сжатие разборы решения',
  },
  {
    id: 'limits',
    tab: 'budget',
    title: 'Лимиты и расписание',
    about: 'Сколько циклу можно потратить и когда работать.',
    keywords: 'расписание ночь дни недели бюджет итераций стоимость зарядка батарея лимит подписки',
  },
  {
    id: 'loop',
    tab: 'budget',
    title: 'Цикл',
    about: 'Таймауты, паузы, починки, пороги экономии, отправка ветки и сон.',
    keywords:
      'таймаут пауза починки неудачи подряд сон компактизация тишина молчит предупреждения стоимость сессии',
  },
  {
    id: 'branch',
    tab: 'git',
    title: 'Ветки, коммиты, пуш и слияние',
    about:
      'Куда цикл коммитит, ветка на задачу, правила коммитов и можно ли агенту пушить и вливать в основные ветки.',
    keywords:
      'ветка префикс push merge main master отправка задача feat fix conventional commits коммиты пожелания шаблон',
  },
  {
    id: 'protected',
    tab: 'git',
    title: 'Запретные файлы',
    about: 'Пути, которые агенты не меняют или не трогают вовсе. По умолчанию запретов нет.',
    keywords: 'запрет файлы .env секреты доступ',
  },
  {
    id: 'variables',
    tab: 'more',
    title: 'Переменные промптов',
    about: 'Свои подстановки {{имя}} для промптов задачи и починки.',
    keywords: 'промпт шаблон подстановка переменная',
  },
  {
    id: 'copy',
    tab: 'more',
    title: 'Скопировать из проекта',
    about: 'Взять модели, цикл, метки или агента у другого проекта.',
    keywords: 'копировать другой проект шаблон',
  },
  {
    id: 'danger',
    tab: 'more',
    title: 'Отключение и удаление',
    about: 'Убрать проект из приложения или удалить его данные цикла.',
    keywords: 'удалить отключить корзина',
  },
];

// Совпадение раздела с запросом: каждое слово запроса встречается в названии, описании или ключевых словах
export function matchesSettings(section: SettingsSectionMeta, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = `${section.title} ${section.about} ${section.keywords}`.toLowerCase();
  return words.every(word => text.includes(word));
}

export function sectionTab(id: string | undefined): ProjectSettingsTab | null {
  return PROJECT_SETTINGS_SECTIONS.find(section => section.id === id)?.tab ?? null;
}

import type { report as en } from '../en/report';
import type { Translation } from '../translation';

export const report = {
  period: 'Период: {{from}} — {{to}}\n{{content}}',
  iterations:
    'Итераций {{count}}: готово {{committed}}, план {{plan}}, откатов {{rolledBack}}, пустых {{empty}}, оборвано {{interrupted}}',
  work: 'Работа агента: {{minutes}} мин, расход ${{cost}}',
  doneTasks: 'Сделанные задачи:',
  commits: 'Коммиты по репозиториям:',
  rollbacks: 'Откаты:',
  rollback: '№{{number}} {{task}} — {{reason}}',
  decisions: 'Решения агента:\n{{text}}',
  blocked: 'Заблокированные задачи:\n{{text}}',
  next: 'Дальше: {{task}} (открытых задач {{count}})',
  backlogEmpty: 'бэклог пуст',
  clipped: '\n…выжимка обрезана',
  more: '- …и ещё {{count}}',
  prompt: `Ты пишешь утреннюю сводку для разработчика о том, что автономный агент сделал в его проекте за период.
Ниже выжимка из журнала цикла. Не используй инструменты и ничего не выдумывай сверх выжимки.

Ответь по-русски, коротко, в таком виде:
Итог: одно-два предложения о главном.
Сделано: до 6 пунктов, сгруппируй мелкие коммиты в смысловые изменения.
Проблемы: откаты и заблокированные задачи с причиной, если есть.
Проверить человеку: что стоит посмотреть руками (ветки, решения агента, рискованные изменения).

Выжимка:
{{digest}}`,
  daily: {
    title: 'Autopilot · сводка за сутки',
    line: '{{count}} итер.: готово {{committed}}, откатов {{rolledBack}}, план {{plan}}',
    lineCost:
      '{{count}} итер.: готово {{committed}}, откатов {{rolledBack}}, план {{plan}}, ${{cost}}',
    more: '…и ещё {{count}}',
    rollback: '✗ №{{number}} {{task}}: {{reason}}',
    next: 'Дальше: {{task}}',
  },
  run: {
    title: 'Отчёт за запуск',
    body: '{{count}} итер.: готово {{committed}}, откатов {{rolledBack}}',
    bodyCost: '{{count}} итер.: готово {{committed}}, откатов {{rolledBack}}, ${{cost}}',
  },
  memory: {
    rotated:
      'Память цикла: старшие записи {{key}}.md перенесены в архив, в файле ≈{{after}} ток. из ≈{{before}}',
    failed: 'Память цикла: {{key}}.md не перенесён в архив — {{error}}',
  },
  noReason: 'причина не записана',
} satisfies Translation<typeof en>;

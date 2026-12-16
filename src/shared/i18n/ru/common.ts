import type { common as en } from '../en/common';
import type { Translation } from '../translation';

export const common = {
  format: {
    today: 'сегодня {{time}}',
    underMinute: '<1 мин',
    minutes: '{{minutes}} мин',
    hours: '{{hours}} ч',
    hoursMinutes: '{{hours}} ч {{minutes}} мин',
  },
} satisfies Translation<typeof en>;

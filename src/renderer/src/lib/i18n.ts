import { isLocale } from '@shared/i18n';
import { setLocale } from '@shared/i18n/instance';

// Переводчик окна. Язык приходит из главного процесса: сразу при загрузке через мост (без мигания текста)
// и потом событием locale. Смена языка пересобирает дерево интерфейса (LocaleRoot), поэтому t можно звать
// где угодно, не только в компонентах с хуком
if (isLocale(window.loop.locale)) void setLocale(window.loop.locale);

export { currentLocale, i18nInstance, intlTag, setLocale, t } from '@shared/i18n/instance';

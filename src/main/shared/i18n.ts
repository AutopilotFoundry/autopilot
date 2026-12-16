// Переводчик главного процесса: тексты, которые приложение составляет само (ошибки, журнал цикла, уведомления,
// Telegram, промпты агентам), пишутся на языке интерфейса. Язык ставит корень композиции из настроек
export {
  currentLocale,
  formatDate,
  formatTime,
  setLocale,
  t,
  translatorFor,
} from '@shared/i18n/instance';

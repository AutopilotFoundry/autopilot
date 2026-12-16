import type { validation as en } from '../en/validation';
import type { Translation } from '../translation';

export const validation = {
  fileName: 'Только буквы, цифры, точка, дефис и подчёркивание',
  subagentName: 'Имя субагента — латиница в нижнем регистре, цифры и дефис',
  subagentDescription: 'Опиши, когда звать субагента',
  subagentPrompt: 'У субагента должна быть инструкция',
  branchSlug: 'В шаблоне нужен {slug}',
  regex: 'Неверное регулярное выражение',
  docPath: 'Путь к документу — латиница, цифры, точки, дефисы, слэши и *',
  repoPath: 'Путь от корня репозитория, без .. и /',
  variableName: 'Имя: латиница, цифры и подчёркивание',
  httpsOnly: 'Только https',
  customAgentName: 'У своего агента должно быть имя',
  customAgentCommand: 'У своего агента должна быть команда',
  tooSmall: 'не меньше {{minimum}}',
  tooBig: 'не больше {{maximum}}',
  required: 'обязательно',
  invalid: 'неверное значение',
  issue: '{{path}} — {{message}}',
} satisfies Translation<typeof en>;

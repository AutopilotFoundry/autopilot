import type { LoopSettings } from '@shared/project-config';

// Пуш и слияние агентом: что запрещено настройками проекта. Шаблоны — для обрыва команды на ходу у любого агента,
// правила — для запрета заранее у Claude (Bash(префикс:*))
interface GitRule {
  pattern: string;
  claude: string[];
}

// git, затем глобальные флаги (-C папка, -c ключ=значение, --no-pager…), затем подкоманда
const GIT = String.raw`\bgit(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+`;

const PUSH: GitRule[] = [
  { pattern: `${GIT}push\\b`, claude: ['Bash(git push:*)'] },
  { pattern: String.raw`\bgh\s+pr\s+create\b`, claude: ['Bash(gh pr create:*)'] },
];

const MERGE: GitRule[] = [
  { pattern: `${GIT}merge\\b`, claude: ['Bash(git merge:*)'] },
  {
    pattern: `${GIT}(?:switch|checkout)\\s+(?:main|master)\\b`,
    claude: [
      'Bash(git switch main:*)',
      'Bash(git switch master:*)',
      'Bash(git checkout main:*)',
      'Bash(git checkout master:*)',
    ],
  },
  { pattern: String.raw`\bgh\s+pr\s+merge\b`, claude: ['Bash(gh pr merge:*)'] },
];

export class GitGuardPolicy {
  public patterns(loop: LoopSettings): string[] {
    return this.rules(loop).map(rule => rule.pattern);
  }

  public claudeRules(loop: LoopSettings): string[] {
    return this.rules(loop).flatMap(rule => rule.claude);
  }

  private rules(loop: LoopSettings): GitRule[] {
    return [...(loop.agentPush ? [] : PUSH), ...(loop.agentMerge ? [] : MERGE)];
  }
}

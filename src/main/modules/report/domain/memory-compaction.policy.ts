// Как сжимается файл памяти цикла: что остаётся дословно, что получает модель и в каком виде принимается ответ
const TAIL_SHARE = 0.25;
// Граница записи: заголовок раздела или пункт списка в начале строки
const ENTRY_START = /\n(?=#{1,4} |- |\* |\d+\. )/g;

export class MemoryCompactionPolicy {
  // Свежий хвост — последние целые записи общим объёмом до четверти цели; остальное сжимается
  public split(content: string, targetChars: number): { head: string; tail: string } {
    const tailBudget = Math.round(targetChars * TAIL_SHARE);
    const from = Math.max(content.length - tailBudget, 0);
    let cut = content.length;
    for (const match of content.matchAll(ENTRY_START)) {
      if (match.index >= from) {
        cut = match.index + 1;
        break;
      }
    }
    return { head: content.slice(0, cut).trimEnd(), tail: content.slice(cut).trim() };
  }

  public prompt(key: 'decisions' | 'analysis', head: string, budgetChars: number): string {
    const kind = key === 'decisions' ? 'принятые решения' : 'разборы механик и обоснования задач';
    return `Ниже старшая часть файла памяти автономного цикла разработки (${kind}). Свежие записи идут после неё и не входят сюда.
Перепиши её не длиннее ${budgetChars} символов — это жёсткий предел, сейчас ${head.length}.
Как сжимать:
- оставь только действующие правила, решения и факты, на которые опирается следующая работа: числа, имена файлов и модулей, причины;
- убери выполненное и отменённое, историю обсуждений, пересказ кода, повторы и то, что видно из самого репозитория;
- объедини близкие записи в одну строку, пиши коротко, пунктами под заголовками разделов;
- при нехватке места жертвуй подробностями, а не правилами и запретами.
Ответь только новым текстом в Markdown, без вступления и без обёртки в блок кода.

${head}`;
  }

  // Модель иногда оборачивает ответ в блок кода: обёртка снимается
  public clean(text: string): string {
    const trimmed = text.trim();
    const fenced = /^```(?:markdown|md)?\n([\s\S]*?)\n```$/.exec(trimmed);
    return (fenced?.[1] ?? trimmed).trim();
  }
}

import { t } from '../../../../shared/i18n';

// Лимит подписки обрывает сессию: его узнаём по тексту ответа CLI. Тексты разные у агентов и версий:
// «You've hit your 5-hour limit · resets 2pm (Europe/Moscow)», «5-hour limit reached ∙ resets 2pm»,
// «Claude AI usage limit reached|1734000000», «Weekly limit reached», у Codex — «You've hit your usage limit… try again in 1 hour 3 minutes»
const LIMIT_PATTERNS = [
  /(?:you've |you have )?hit your [^"\n|]{0,40}?limit[^"\n]{0,120}/i,
  /\b(?:claude ai )?usage limit reached[^"\n]{0,120}/i,
  /\b(?:5-hour|five-hour|session|weekly|opus|sonnet|daily) limit reached[^"\n]{0,120}/i,
];
// Сообщение о лимите — последнее, что пишет сессия; хвост вывода не даёт принять за лимит прочитанный агентом файл
const TAIL_CHARS = 4000;

const EPOCH_PATTERN = /limit reached\|(\d{10,13})/i;
const IN_PATTERN =
  /(?:try again|retry|resets?) in\s+((?:\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m)\b[\s,and]*)+)/i;
const IN_PART = /(\d+)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m)\b/gi;
const AT_PATTERN =
  /(?:resets?|try again)\s+(?:at\s+)?(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s*(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:\(([\w/+-]+)\))?/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// Сессия короче этого без единого действия и с ошибкой — агент недоступен, а не провалил задачу
const UNAVAILABLE_MS = 90_000;
// Сброс дальше этого срока считается ошибкой разбора: ожидание идёт проверками по интервалу
const MAX_RESET_MS = 8 * 24 * 3_600_000;

export interface LimitHit {
  text: string;
  // Когда лимит обещает сброситься; null — время не сообщено или не разобрано
  resetsAt: Date | null;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export class LimitPolicy {
  public detect(text: string): string | null {
    return this.hit(text, new Date())?.text ?? null;
  }

  public hit(text: string, now: Date): LimitHit | null {
    const tail = text.length > TAIL_CHARS ? text.slice(text.length - TAIL_CHARS) : text;
    for (const pattern of LIMIT_PATTERNS) {
      const match = pattern.exec(tail);
      if (match) {
        const found = match[0].replace(/\\n.*$/, '').trim();
        return { text: found, resetsAt: this.resetsAt(found, now) };
      }
    }
    return null;
  }

  // Свой CLI: шаблон текста лимита и коды выхода из его описания
  public custom(
    text: string,
    exitCode: number | null,
    agent: { limitPattern: string; limitExitCodes: number[] } | null,
    now: Date,
  ): LimitHit | null {
    if (agent === null) return null;
    if (exitCode !== null && agent.limitExitCodes.includes(exitCode))
      return {
        text: t('journal:limit.exitCode', { code: exitCode }),
        resetsAt: this.resetsAt(text, now),
      };
    if (!agent.limitPattern) return null;
    const match = new RegExp(agent.limitPattern, 'i').exec(text);
    if (!match) return null;
    const line = text.slice(text.lastIndexOf('\n', match.index) + 1).split('\n')[0] ?? match[0];
    return { text: line.trim().slice(0, 200), resetsAt: this.resetsAt(line, now) };
  }

  // Страховка для неизвестных текстов: сессия кончилась ошибкой за считанные секунды, не сделав ни одного
  // действия. Так выглядит исчерпанный лимит или недоступный агент, а не неудача задачи: цикл переходит к запасному
  // агенту или ждёт, вместо того чтобы копить неудачи подряд
  public unavailable(
    session: { exitCode: number | null; errorText: string; timedOut: boolean; aborted: boolean },
    tools: number,
    elapsedMs: number,
  ): LimitHit | null {
    if (session.timedOut || session.aborted || tools > 0 || elapsedMs > UNAVAILABLE_MS) return null;
    const failed =
      (session.exitCode !== null && session.exitCode !== 0) || session.errorText.trim() !== '';
    if (!failed) return null;
    const reason = session.errorText.trim().split('\n').pop()?.slice(0, 200);
    return {
      text: reason
        ? t('journal:limit.unavailableReason', { seconds: Math.round(elapsedMs / 1000), reason })
        : t('journal:limit.unavailable', { seconds: Math.round(elapsedMs / 1000) }),
      resetsAt: this.resetsAt(session.errorText, new Date()),
    };
  }

  public resetsAt(text: string, now: Date): Date | null {
    const at = this.parseEpoch(text) ?? this.parseIn(text, now) ?? this.parseAt(text, now);
    if (at === null) return null;
    const ahead = at.getTime() - now.getTime();
    return ahead > 0 && ahead <= MAX_RESET_MS ? at : null;
  }

  private parseEpoch(text: string): Date | null {
    const match = EPOCH_PATTERN.exec(text);
    if (!match?.[1]) return null;
    const value = Number(match[1]);
    return new Date(match[1].length > 10 ? value : value * 1000);
  }

  private parseIn(text: string, now: Date): Date | null {
    const match = IN_PATTERN.exec(text);
    if (!match?.[1]) return null;
    let ms = 0;
    for (const part of match[1].matchAll(IN_PART)) {
      const amount = Number(part[1]);
      const unit = (part[2] ?? '').toLowerCase();
      if (unit.startsWith('d')) ms += amount * 86_400_000;
      else if (unit.startsWith('h')) ms += amount * 3_600_000;
      else ms += amount * 60_000;
    }
    return ms > 0 ? new Date(now.getTime() + ms) : null;
  }

  // «resets 2pm (Europe/Moscow)», «resets 2:30pm», «resets Dec 15, 3am (UTC)»: ближайшее такое время в поясе
  private parseAt(text: string, now: Date): Date | null {
    const match = AT_PATTERN.exec(text);
    if (!match?.[3]) return null;
    const meridiem = match[5]?.toLowerCase();
    // Число без am/pm и минут — скорее часть другого текста, чем время
    if (!meridiem && match[4] === undefined) return null;
    let hour = Number(match[3]);
    const minute = Number(match[4] ?? '0');
    if (hour > 23 || minute > 59) return null;
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    const zone = this.validZone(match[6]);
    const today = this.zonedParts(now, zone);
    const month = match[1] ? MONTHS.indexOf(match[1].toLowerCase()) : today.month;
    const day = match[2] ? Number(match[2]) : today.day;
    const target = this.fromZoned({ year: today.year, month, day, hour, minute }, zone);
    if (target.getTime() > now.getTime()) return target;
    return match[1]
      ? this.fromZoned({ year: today.year + 1, month, day, hour, minute }, zone)
      : new Date(target.getTime() + 86_400_000);
  }

  private validZone(zone: string | undefined): string | undefined {
    if (!zone) return undefined;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone });
      return zone;
    } catch {
      return undefined;
    }
  }

  private zonedParts(date: Date, zone: string | undefined): ZonedParts {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    }).formatToParts(date);
    const value = (type: Intl.DateTimeFormatPartTypes): number =>
      Number(parts.find(part => part.type === type)?.value ?? '0');
    return {
      year: value('year'),
      month: value('month') - 1,
      day: value('day'),
      hour: value('hour'),
      minute: value('minute'),
    };
  }

  // Местное время пояса → момент: смещение пояса берётся в самой точке, так переход на летнее время учтён
  private fromZoned(wallTime: ZonedParts, zone: string | undefined): Date {
    const wall = Date.UTC(
      wallTime.year,
      wallTime.month,
      wallTime.day,
      wallTime.hour,
      wallTime.minute,
    );
    const seen = this.zonedParts(new Date(wall), zone);
    const offset = Date.UTC(seen.year, seen.month, seen.day, seen.hour, seen.minute) - wall;
    return new Date(wall - offset);
  }
}

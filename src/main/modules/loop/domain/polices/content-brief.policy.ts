import type { ContentSettings } from '@shared/content';
import { GENERATOR_KINDS } from '@shared/content';
import { frameSize } from '@shared/content-style';
import { libraryPublicPath } from '@shared/library';

import { t } from '../../../../shared/i18n';

// Настройки видео-проекта текстом для агента: формат, генераторы, планка качества, бюджет, рубрики с персонажами
// и, если есть, что зашло по просмотрам. Подставляется в промпт как {{content}}
export class ContentBriefPolicy {
  public brief(content: ContentSettings, stats: string): string {
    const { format } = content;
    const { width, height } = frameSize(format);
    const lines = [
      t('prompts:contentBrief.format', {
        aspect: format.aspect,
        width,
        height,
        fps: format.fps,
        minSec: format.minSec,
        maxSec: format.maxSec,
        style: t(`prompts:contentBrief.style.${content.style}`),
      }),
      this.generators(content),
      t('prompts:contentBrief.quality', {
        criteria: content.quality.criteria.join('; '),
        minScore: content.quality.minScore,
      }),
      t('prompts:contentBrief.budget', {
        perVideo: this.money(content.costs.maxPerVideoUsd),
        perDay: this.money(content.costs.maxPerDayUsd),
      }),
      ...this.series(content),
      ...this.library(content),
    ];
    if (stats) lines.push(t('prompts:contentBrief.stats', { stats }));
    if (content.playbook.trim())
      lines.push(t('prompts:contentBrief.playbook', { playbook: content.playbook.trim() }));
    return lines.join('\n');
  }

  private generators(content: ContentSettings): string {
    const list = GENERATOR_KINDS.filter(kind => content.generators[kind].provider).map(kind => {
      const generator = content.generators[kind];
      return `${kind} — ${generator.provider}${generator.model ? ` ${generator.model}` : ''}`;
    });
    return list.length > 0
      ? t('prompts:contentBrief.generators', { list: list.join(', ') })
      : t('prompts:contentBrief.noGenerators');
  }

  private series(content: ContentSettings): string[] {
    const active = content.series.filter(series => series.enabled);
    if (active.length === 0) return [t('prompts:contentBrief.noSeries')];
    const lines = [t('prompts:contentBrief.series')];
    for (const series of active) {
      lines.push(
        t('prompts:contentBrief.seriesLine', {
          name: series.name,
          perDay: series.perDay,
          language: series.language,
          brief: series.brief,
        }),
      );
      if (series.tone || series.audience)
        lines.push(
          t('prompts:contentBrief.seriesTone', {
            tone: series.tone || '—',
            audience: series.audience || '—',
          }),
        );
      if (series.styleGuide)
        lines.push(t('prompts:contentBrief.seriesStyle', { style: series.styleGuide }));
      for (const character of series.characters)
        lines.push(
          t('prompts:contentBrief.character', {
            name: character.name,
            description: character.description,
            voice: character.voice
              ? t('prompts:contentBrief.voice', { voice: character.voice })
              : '',
            references:
              character.references.length > 0
                ? t('prompts:contentBrief.references', {
                    files: character.references.map(file => libraryPublicPath(file)).join(', '),
                  })
                : '',
          }),
        );
    }
    return lines;
  }

  private library(content: ContentSettings): string[] {
    if (content.library.length === 0) return [];
    return [
      t('prompts:contentBrief.library'),
      ...content.library.map(item =>
        t('prompts:contentBrief.libraryLine', {
          path: libraryPublicPath(item.file),
          name: item.name,
          use: t(`prompts:contentBrief.use.${item.use}`),
          series:
            item.series.length > 0
              ? t('prompts:contentBrief.librarySeries', { series: item.series.join(', ') })
              : '',
          description: item.description ? `: ${item.description}` : '',
        }),
      ),
    ];
  }

  private money(usd: number): string {
    return usd > 0 ? `$${usd}` : t('prompts:contentBrief.unlimited');
  }
}

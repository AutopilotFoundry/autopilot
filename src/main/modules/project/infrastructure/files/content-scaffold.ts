import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { ContentSettings } from '@shared/content';
import { frameSize } from '@shared/content-style';
import { LIBRARY_ENV, LIBRARY_PUBLIC_DIR } from '@shared/library';

import type { GitClient } from '../../../../platform/git/git.client';
import { t } from '../../../../shared/i18n';
import type { ContentScaffoldPort } from '../../application/ports/content-scaffold.port';

const REMOTION_VERSION = '4.0.550';

// Шаблон видео-проекта: Remotion с одной композицией на эпизод. Пишется только в папку без package.json,
// а папку без git делает репозиторием с первым коммитом — цикл работает в ветках, как с кодом
export class ContentScaffold implements ContentScaffoldPort {
  public constructor(private readonly git: GitClient) {}

  public async prepare(rootDir: string, content: ContentSettings): Promise<void> {
    const hasPackage = await stat(join(rootDir, 'package.json')).then(
      () => true,
      () => false,
    );
    if (!hasPackage) {
      for (const [path, text] of Object.entries(this.files(content)))
        await this.write(join(rootDir, path), text);
    }
    if (!(await this.git.isRepo(rootDir)))
      await this.git.initWithCommit(rootDir, t('content:initialCommit'));
  }

  private async write(path: string, text: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text, { flag: 'wx' });
  }

  private files(content: ContentSettings): Record<string, string> {
    const { format } = content;
    const { width, height } = frameSize(format);
    const guide = t('content:guide', {
      aspect: format.aspect,
      width: String(width),
      height: String(height),
      fps: String(format.fps),
      minSec: String(format.minSec),
      maxSec: String(format.maxSec),
    });
    return {
      'package.json': `${JSON.stringify(
        {
          name: 'video-project',
          private: true,
          type: 'module',
          scripts: {
            library: 'node scripts/library.mjs',
            check: 'node scripts/library.mjs && tsc --noEmit && remotion compositions src/index.ts',
            studio: 'node scripts/library.mjs && remotion studio src/index.ts',
            render: 'node scripts/render.mjs',
          },
          dependencies: {
            '@remotion/cli': REMOTION_VERSION,
            react: '18.3.1',
            'react-dom': '18.3.1',
            remotion: REMOTION_VERSION,
          },
          devDependencies: { '@types/react': '18.3.12', typescript: '5.6.3' },
        },
        null,
        2,
      )}\n`,
      'tsconfig.json': `${JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2022',
            module: 'ESNext',
            moduleResolution: 'Bundler',
            jsx: 'react-jsx',
            strict: true,
            skipLibCheck: true,
            resolveJsonModule: true,
            noEmit: true,
          },
          include: ['src'],
        },
        null,
        2,
      )}\n`,
      '.gitignore': `node_modules/\nout/\n${LIBRARY_PUBLIC_DIR}/\n`,
      'CLAUDE.md': guide,
      'AGENTS.md': guide,
      'src/format.ts': [
        `export const WIDTH = ${width};`,
        `export const HEIGHT = ${height};`,
        `export const FPS = ${format.fps};`,
        `export const MIN_SECONDS = ${format.minSec};`,
        `export const MAX_SECONDS = ${format.maxSec};`,
        '',
      ].join('\n'),
      'src/index.ts':
        "import { registerRoot } from 'remotion';\n\nimport { Root } from './root';\n\nregisterRoot(Root);\n",
      'src/root.tsx': `import { Composition } from 'remotion';

import { episodes } from './episodes';
import { FPS, HEIGHT, WIDTH } from './format';

export const Root = () => (
  <>
    {episodes.map(episode => (
      <Composition
        key={episode.slug}
        id={episode.slug}
        component={episode.component}
        durationInFrames={Math.round(episode.seconds * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
    ))}
  </>
);
`,
      'src/episodes/index.ts': `import type { ComponentType } from 'react';

import { dialogueEpisode, dialogueSeconds } from '../formats/dialogue';

import exampleDialogue from './example-dialogue/episode.json';
import { Sample } from './sample';

export interface Episode {
  slug: string;
  seconds: number;
  component: ComponentType;
}

// Эпизод формата «диалог» — это episode.json и строка здесь: длина считается по планам
export const episodes: Episode[] = [
  { slug: 'sample', seconds: ${format.minSec}, component: Sample },
  {
    slug: 'example-dialogue',
    seconds: dialogueSeconds(exampleDialogue),
    component: dialogueEpisode(exampleDialogue),
  },
];
`,
      'src/episodes/example-dialogue/episode.json': `${JSON.stringify(
        {
          title: t('content:example.title'),
          question: t('content:example.question'),
          speakers: {
            [t('content:dialogue.naive')]: '#FFD54F',
            [t('content:dialogue.skeptic')]: '#80DEEA',
          },
          shots: [
            {
              speaker: t('content:dialogue.naive'),
              line: t('content:example.line1'),
              scene: '',
              seconds: 3.5,
            },
            {
              speaker: t('content:dialogue.skeptic'),
              line: t('content:example.line2'),
              scene: '',
              seconds: 3,
            },
            {
              speaker: t('content:dialogue.naive'),
              line: t('content:example.line3'),
              scene: '',
              seconds: 3,
            },
            {
              speaker: t('content:dialogue.skeptic'),
              line: t('content:example.line4'),
              scene: '',
              seconds: 4.5,
            },
          ],
        },
        null,
        2,
      )}\n`,
      'src/formats/dialogue.tsx': DIALOGUE_FORMAT,
      'src/episodes/sample/index.tsx': `import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';

export const Sample = () => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: '#111', alignItems: 'center', justifyContent: 'center' }}>
      <h1 style={{ color: 'white', fontSize: 96, fontFamily: 'sans-serif', opacity }}>
        {${JSON.stringify(t('content:episode'))}}
      </h1>
    </AbsoluteFill>
  );
};
`,
      // Библиотека материалов человека живёт вне git, в папке цикла: перед рендером она копируется в public/library
      'scripts/library.mjs': `import { cpSync, existsSync, rmSync } from 'node:fs';

const source = process.env.${LIBRARY_ENV};
const target = '${LIBRARY_PUBLIC_DIR}';
rmSync(target, { recursive: true, force: true });
if (source && existsSync(source)) cpSync(source, target, { recursive: true });
`,
      'scripts/render.mjs': `import { spawnSync } from 'node:child_process';

const library = spawnSync('node', ['scripts/library.mjs'], { stdio: 'inherit' });
if (library.status !== 0) process.exit(library.status ?? 1);
const slug = process.argv[2];
if (!slug) {
  console.error('usage: npm run render -- <slug>');
  process.exit(2);
}
const result = spawnSync('npx', ['remotion', 'render', 'src/index.ts', slug, \`out/\${slug}.mp4\`], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
`,
      'public/media/.gitkeep': '',
    };
  }
}

// Композиция формата «диалог»: планы-клипы с голосом, субтитры кусками, крючок-заголовок в начале, вопрос зрителю в
// конце, музыка тихим фоном. Эпизод описывается данными (episode.json), код агент не пишет
const DIALOGUE_FORMAT = `import type { CSSProperties } from 'react';
import {
  AbsoluteFill,
  Audio,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

export interface DialogueShot {
  speaker: string;
  line: string;
  scene?: string;
  // Клип плана от public: media/<эпизод>/shot-01.mp4; без клипа — фон с субтитрами
  clip?: string;
  seconds: number;
}

export interface DialogueData {
  title: string;
  question: string;
  // Цвет имени и субтитров по герою
  speakers?: Record<string, string>;
  music?: string;
  musicVolume?: number;
  hookSeconds?: number;
  questionSeconds?: number;
  shots: DialogueShot[];
}

const HOOK_SECONDS = 2.5;
const QUESTION_SECONDS = 2.5;
const WORDS_PER_CAPTION = 3;

export function dialogueSeconds(data: DialogueData): number {
  return data.shots.reduce((sum, shot) => sum + shot.seconds, 0) + (data.questionSeconds ?? QUESTION_SECONDS);
}

export function dialogueEpisode(data: DialogueData) {
  return function Episode() {
    return <Dialogue data={data} />;
  };
}

const outline: CSSProperties = {
  WebkitTextStroke: '6px black',
  paintOrder: 'stroke fill',
  fontFamily: 'Inter, Arial, sans-serif',
  fontWeight: 900,
};

function Dialogue({ data }: { data: DialogueData }) {
  const { fps } = useVideoConfig();
  let from = 0;
  const shots = data.shots.map(shot => {
    const start = from;
    from += Math.round(shot.seconds * fps);
    return { shot, start, frames: Math.round(shot.seconds * fps) };
  });
  return (
    <AbsoluteFill style={{ background: '#101014' }}>
      {shots.map(({ shot, start, frames }, index) => (
        <Sequence key={index} from={start} durationInFrames={frames}>
          <Shot shot={shot} color={data.speakers?.[shot.speaker] ?? 'white'} />
        </Sequence>
      ))}
      <Sequence durationInFrames={Math.round((data.hookSeconds ?? HOOK_SECONDS) * fps)}>
        <Hook text={data.title} />
      </Sequence>
      <Sequence from={from}>
        <Question text={data.question} />
      </Sequence>
      {data.music ? <Audio src={staticFile(data.music)} volume={data.musicVolume ?? 0.12} /> : null}
    </AbsoluteFill>
  );
}

function Shot({ shot, color }: { shot: DialogueShot; color: string }) {
  return (
    <AbsoluteFill>
      {shot.clip ? (
        <OffthreadVideo src={staticFile(shot.clip)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      ) : null}
      <Captions line={shot.line} seconds={shot.seconds} color={color} speaker={shot.speaker} />
    </AbsoluteFill>
  );
}

// Субтитры кусками по несколько слов, время куска — по его длине в буквах; ниже середины, вне интерфейса площадок
function Captions({ line, seconds, color, speaker }: { line: string; seconds: number; color: string; speaker: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = line.split(/\\s+/).filter(Boolean);
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += WORDS_PER_CAPTION) chunks.push(words.slice(i, i + WORDS_PER_CAPTION).join(' '));
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0) || 1;
  const speech = seconds * fps * 0.92;
  let at = 0;
  let current = chunks[chunks.length - 1] ?? '';
  for (const chunk of chunks) {
    at += (chunk.length / total) * speech;
    if (frame < at) {
      current = chunk;
      break;
    }
  }
  const pop = interpolate(frame % Math.max(1, Math.round(speech / Math.max(chunks.length, 1))), [0, 4], [0.85, 1], {
    extrapolateRight: 'clamp',
  });
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-start', alignItems: 'center', paddingTop: '60%' }}>
      <div style={{ ...outline, color, fontSize: 40, marginBottom: 12 }}>{speaker}</div>
      <div
        style={{
          ...outline,
          color: 'white',
          fontSize: 84,
          textAlign: 'center',
          lineHeight: 1.1,
          padding: '0 80px',
          transform: \`scale(\${pop})\`,
          textTransform: 'uppercase',
        }}>
        {current}
      </div>
    </AbsoluteFill>
  );
}

function Hook({ text }: { text: string }) {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, 6], [0.7, 1], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-start', alignItems: 'center', paddingTop: '14%' }}>
      <div
        style={{
          ...outline,
          WebkitTextStroke: '0',
          background: '#FFE14D',
          color: '#111',
          fontSize: 66,
          padding: '18px 34px',
          borderRadius: 18,
          maxWidth: '84%',
          textAlign: 'center',
          transform: \`scale(\${scale}) rotate(-2deg)\`,
        }}>
        {text}
      </div>
    </AbsoluteFill>
  );
}

function Question({ text }: { text: string }) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: '#101014', justifyContent: 'center', alignItems: 'center', opacity }}>
      <div style={{ ...outline, WebkitTextStroke: '0', color: 'white', fontSize: 78, textAlign: 'center', padding: '0 90px' }}>
        {text}
      </div>
    </AbsoluteFill>
  );
}
`;

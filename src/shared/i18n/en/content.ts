export const content = {
  kind: {
    code: 'Code',
    content: 'Video',
    codeAbout: 'Repositories, checks and commits: the loop builds the product',
    contentAbout:
      'A short video pipeline: scripts, motion code, generated assets, render and publishing',
  },
  style: {
    dialogue: 'Two characters argue',
    dialogueAbout:
      'A naive one and a skeptic take apart an everyday belief: own voices, lip sync, captions, a question to the viewer',
    ads: 'Ads and motion',
    adsAbout: 'Product promos and explainers drawn with code: text, shapes, screenshots, music',
    cartoon: 'Cartoon series',
    cartoonAbout: 'Recurring characters from image and video generators, assembled by code',
    facts: 'Facts and stories',
    factsAbout: 'Narrated shorts on a topic: voice, footage from generators, captions',
  },
  criteria: {
    readable: 'Text is readable on a phone and stays inside the safe area',
    hook: 'The first two seconds give a reason to keep watching',
    consistent: 'Characters and style look the same in every scene',
    artifacts: 'No visual artifacts: extra fingers, melted faces, broken text',
    lipsync: 'Lips move in sync with the line, the speaking character is clear',
    sound: 'Voice and music are in sync with the picture',
  },
  generatorKind: {
    video: 'Video clips',
    image: 'Images',
    voice: 'Voice',
    music: 'Music',
    lipsync: 'Lip sync',
  },
  platform: { youtube: 'YouTube Shorts', tiktok: 'TikTok', instagram: 'Instagram Reels' },
  editor: {
    kind: 'Project kind',
    preset: 'What the channel makes',
    presetCustom: 'Settings differ from every preset',
    format: 'Format',
    aspect: 'Aspect ratio',
    longSide: 'Long side, px',
    fps: 'Frames per second',
    minSec: 'Shortest, s',
    maxSec: 'Longest, s',
    seriesAdd: 'Add a series',
    seriesName: 'Name',
    seriesBrief: 'What it is about',
    seriesTone: 'Tone',
    seriesAudience: 'Audience',
    seriesLanguage: 'Language of the videos',
    seriesPerDay: 'Videos per day',
    seriesChannels: 'Channels',
    seriesChannelsHint: 'Channel names from Publishing; empty — all channels',
    seriesStyle: 'Style guide',
    seriesEnabled: 'The agent plans episodes of this series',
    seriesRemove: 'Remove series {{name}}',
    seriesEmpty: 'No series: the agent plans episodes by the channel idea.',
    newSeries: 'New series',
    characters: 'Characters',
    characterAdd: 'Add a character',
    characterName: 'Name',
    characterDescription: 'Look and personality',
    characterReferences: 'Reference images, paths in the project',
    characterVoice: 'Voice id',
    characterVoiceHint:
      'ElevenLabs voice id (or an OpenAI voice name): the character always speaks with it',
    playbook: 'Format recipe',
    playbookHint:
      'How an episode is built: dramaturgy, stages and generation commands. The agent follows it; the preset fills it.',
    characterSeed: 'Seed or model id at the provider',
    characterRemove: 'Remove character {{name}}',
    newCharacter: 'New character',
    remove: 'Remove {{item}}',
    generatorProvider: 'Provider',
    generatorOff: 'Off',
    generatorModel: 'Model',
    generatorModelHint:
      'fal: a model id from the fal catalog, e.g. fal-ai/kling-video/v2/master/image-to-video',
    priceCall: 'Price per request, USD',
    priceSecond: 'Price per second, USD',
    priceHint: 'Providers do not report prices in advance: the budget counts by these numbers',
    keySet: 'Key added in the app settings',
    keyMissing: 'No key: add it in the app settings, Video section',
    criteria: 'Criteria, one per line',
    criteriaHint:
      'The reviewer model scores frames of every render by them; empty — no frame review',
    minScore: 'Bar, 0–10',
    publishMode: 'Publishing',
    mode: {
      manual: 'Manual',
      manualAbout: 'Renders stay in the releases folder; you publish yourself',
      approve: 'After approval',
      approveAbout: 'Each video waits for your approval on the Video tab',
      auto: 'Automatic',
      autoAbout: 'Videos go out on the channel schedule without asking',
    },
    channelAdd: 'Add a channel',
    channelName: 'Name',
    channelPlatform: 'Platform',
    channelAccount: 'Account',
    channelAccountHint: 'The access is the app secret platform:account',
    channelPrivacy: 'Visibility',
    channelTimes: 'Times, HH:MM',
    channelTags: 'Hashtags',
    channelRemove: 'Remove channel {{name}}',
    newChannel: 'main',
    privacy: { private: 'Private', unlisted: 'Unlisted', public: 'Public' },
    tiktokAudit: 'TikTok publishes only private videos until your TikTok app passes its audit.',
    aiLabel: 'Videos are marked as AI-generated where the platform supports it (YouTube, TikTok).',
    perVideo: 'Per episode, USD',
    perDay: 'Per day, USD',
    budgetHint: '0 — no limit. The agent cannot generate beyond the limit.',
    formatHint: '9:16 fits TikTok, Shorts and Reels',
  },
  wizardTitle: 'Video pipeline',
  wizardAbout:
    'The folder gets a Remotion project and a git repository if it has none. Each episode is a composition the agent writes; generators and channels are set up later in the settings.',
  screen: {
    about: 'Episodes released by the agent, their publishing and the money spent on generation.',
    spentToday: 'generation today',
    spentTotal: 'generation in total',
    published: 'published',
    views: 'views in 30 days',
    publications: 'Publications',
    noPublications:
      'Nothing released yet: the agent releases an episode with autopilot media release when it is finished.',
    assets: 'Generated assets',
    noAssets: 'Nothing generated yet.',
    open: 'Watch',
    link: 'Open on the platform',
    status: {
      draft: 'waiting for render',
      review: 'waiting for you',
      scheduled: 'scheduled',
      uploading: 'uploading',
      published: 'published',
      failed: 'failed',
      rejected: 'rejected',
    },
    action: { approve: 'Approve', reject: 'Reject', retry: 'Retry', now: 'Publish now' },
    stats: '{{views}} views · {{likes}} likes · {{comments}} comments',
    at: 'at {{time}}',
    failed: 'Could not load',
  },
  secrets: {
    title: 'Video: generators and platforms',
    about:
      'Keys of generation providers and access to publishing accounts for video projects. They are encrypted by the system keychain and never shown again.',
    providers: 'Generation providers',
    keyLabel: '{{provider}} API key',
    saved: 'Saved',
    notSet: 'Not set',
    save: 'Save',
    remove: 'Remove',
    accounts: 'Publishing accounts',
    accountName: 'Platform and account',
    accountHint: 'As in the channel settings: youtube:main, tiktok:main, instagram:main',
    accountJson: 'Access, JSON',
    accountHelp: {
      youtube:
        'YouTube: {"clientId","clientSecret","refreshToken"} of a Google OAuth client with the youtube.upload and youtube.readonly scopes.',
      tiktok:
        'TikTok: {"clientKey","clientSecret","refreshToken"} of a TikTok app with video.publish and video.list.',
      instagram:
        'Instagram: {"accessToken","userId"} — a long-lived token of a business account with instagram_content_publish.',
    },
    addAccount: 'Add access',
  },
  library: {
    about:
      'Materials the videos are made of. The agent sees each file with its description and uses it as you say; files stay outside git.',
    suggested: 'This style works best with',
    have: 'added',
    missing: 'not yet',
    add: 'Add',
    drop: 'Drop files here or paste them',
    uploading: 'Uploading…',
    all: 'All',
    empty: 'The library is empty: the agent will draw and generate everything itself.',
    name: 'Name',
    description: 'What is on it and when to use it',
    use: 'How to use',
    series: 'For series',
    seriesHint: 'Empty — for all series',
    open: 'Open',
    remove: 'Remove from library',
    orphans: 'Files without a description',
    orphansAbout:
      'They are on disk but not in the library (an upload without saving the settings, or a removed entry).',
    adopt: 'Add to library',
    delete: 'Delete the file',
    saveHint: 'Uploaded files are on disk; save the settings to give them to the agent.',
    kind: {
      character: 'Characters',
      brand: 'Brand',
      product: 'Product',
      footage: 'Footage',
      background: 'Backgrounds',
      music: 'Music',
      voice: 'Voice samples',
      font: 'Fonts',
      other: 'Other',
    },
    kindAbout: {
      character: 'Images of recurring characters: generators keep their look by them',
      brand: 'Logo, colors, brand book pages',
      product: 'Screenshots and recordings of the product',
      footage: 'Your clips and photos to cut in',
      background: 'Scenes and locations',
      music: 'Tracks you have the rights to',
      voice: 'Samples of the narrator voice',
      font: 'Fonts of the brand',
      other: 'Anything else',
    },
    useName: {
      asset: 'Put in as is',
      reference: 'Reference for generators',
      style: 'Style example',
    },
  },
  characterPick: 'Pick reference images from the library or upload new ones',
  characterUpload: 'Upload',
  wizardLibrary:
    'After the project is created, the settings open on the library: upload characters, logo, footage and music there.',
  dialogue: {
    playbook: `The “two characters argue” format. An episode is 30–60 s, 5–8 shots, each shot is one line of one character.
The naive character confidently states a familiar “obvious” belief about an everyday thing, the skeptic calmly asks where it
came from and in a few lines takes it apart into facts. The ending is a short question to the viewer, no moral.

Dramaturgy:
- Shot 1 is the hook: the familiar thing in frame and the naive character's most debatable line. No intro.
- Shots 2–6 are the argument: lines of 1–2 short sentences (up to 8 seconds of speech), each shifts the meaning; one or two
  surprising facts people want to retell. Only verifiable facts: if unsure, do not claim it.
- The last shot: the skeptic asks the viewer a question; it is also shown large on the final card.
- The topic is an everyday belief (food, money, habits, ads, gadgets) the viewer recognizes in themselves or a friend.

Episode stages (subtasks, in order):
1. Script: src/episodes/<slug>/script.md and src/episodes/<slug>/episode.json following src/episodes/example-dialogue
   (title is the on-screen hook, question is the final question, shots: speaker, line, scene).
2. Voices: for every shot autopilot media generate {"kind":"voice","episode":"<slug>","name":"line-01",
   "prompt":"<line>","voice":"<the character's voice from the settings>"}.
3. Frames: for every shot {"kind":"image","name":"frame-01","prompt":"<scene, both characters, who speaks, angle,
   drawing style from the style guide>","references":[<references of both characters from the library>]}. The drawing
   style and the characters' look are the same in every frame — this matters most.
4. Clips: {"kind":"video","name":"clip-01","prompt":"<the speaking character talks calmly, slight camera move>",
   "references":["public/media/<slug>/frame-01.png"],"seconds":5} (10 when the line is longer than 5 seconds), then lips:
   {"kind":"lipsync","name":"shot-01","video":"public/media/<slug>/clip-01.mp4","audio":"public/media/<slug>/line-01.mp3"}.
5. Assembly: in episode.json every shot gets clip — the path from public (media/<slug>/shot-01.mp4) — and seconds — the line length plus half a
   second; music is a library track if there is one. Check npm run check and npm run render -- <slug>, commit, release.

Regenerate only what failed: the budget counts every request.`,
    seriesName: 'Busting habits',
    seriesBrief:
      'The naive one confidently repeats an everyday belief, the skeptic calmly takes apart where it came from. Topics: food, money, habits, ads, gadgets.',
    seriesTone: 'calm, smart, with dry irony',
    seriesStyle:
      'One consistent 2D cartoon style, soft colors, simple backgrounds, the characters always look the same.',
    language: 'en',
    naive: 'Naive',
    naiveAbout:
      'Good-natured and confident, believes ads and habits. Describe the look and upload references.',
    skeptic: 'Skeptic',
    skepticAbout:
      'Calm and ironic, asks inconvenient questions. Describe the look and upload references.',
  },
  example: {
    title: 'Eight glasses of water a day?',
    question: 'How much do you drink?',
    line1: 'You must drink eight glasses of water a day, everybody knows that!',
    line2: 'And who counted that?',
    line3: 'Well… doctors, probably.',
    line4: 'You already get about half of your water from food.',
  },
  guide: `# Video project

This repository is a short video pipeline run by Autopilot. Every episode is a Remotion composition.

- Format: {{aspect}}, {{width}}×{{height}}, {{fps}} fps, {{minSec}}–{{maxSec}} s. The values live in \`src/format.ts\`.
- An episode lives in \`src/episodes/<slug>/\` and is registered in \`src/episodes/index.ts\`.
- The human's materials (characters, brand, footage, music) are in \`public/library/<kind>/\`, read-only; the list with
  descriptions is in the prompt. Use them as the description says.
- Generated images, footage and voice go to \`public/media/<slug>/\` and are referenced with \`staticFile()\`.
- \`npm run check\` must pass: types and the list of compositions. \`npm run render -- <slug>\` renders \`out/<slug>.mp4\`.
- Keep the scenes short, put text inside the safe area and start with a hook.
`,
  episode: 'Sample episode',
  initialCommit: 'chore: video project from Autopilot template',
};

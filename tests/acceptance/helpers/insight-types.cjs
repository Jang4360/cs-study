// One sample article per type (docs/intent/ai-insights-sources-formats.md 3절), every optional section filled.
// Used by tests/unit/ai-types.test.mjs and tests/acceptance/ai.spec.cjs. Owned by Claude.
const base = (id, type, over = {}) => ({
  id,
  type,
  title: `${type} 샘플 ${id}`,
  tags: ['Claude'],
  sourceDate: '2026-11-20',
  createdAt: '2026-11-21',
  summary3: [`${type} 첫째 줄`, `${type} 둘째 줄`, `${type} 셋째 줄`],
  sources: [
    { title: '공식 문서 — 원문', url: 'https://code.claude.com/docs/en/plugins' },
    { title: 'GitHub 저장소', url: 'https://github.com/anthropics/claude-code' },
  ],
  ...over,
});

const samples = {
  guide: (id, over) => base(id, 'guide', {
    audience: ['Claude Code에 플러그인을 처음 붙여 보는 분', '팀 공용 설정을 나누고 싶은 분'],
    intro: { what: ['플러그인은 명령·에이전트·훅을 한 번에 설치하는 묶음입니다.'], whyNow: ['공식 마켓에 새 플러그인 5종이 올라왔습니다.'] },
    setup: [
      { text: '마켓을 추가합니다.', code: '/plugin marketplace add anthropics/claude-code' },
      { text: '플러그인을 설치합니다.', code: '/plugin install code-review' },
      { text: 'Claude Code를 다시 시작합니다.' },
    ],
    prompts: [{ title: '변경 사항 검토', prompt: '/code-review' }],
    pricing: ['플러그인은 무료이며 Claude Code 요금제 안에서 동작합니다.'],
    alternatives: { alternatives: ['직접 만든 슬래시 명령'], avoid: ['저장소에 맞춤 규칙이 많아 공용 플러그인이 맞지 않을 때'] },
    cautions: ['플러그인은 셸 명령을 실행할 수 있어 출처를 확인해야 합니다.'],
    ...over,
  }),
  features: (id, over) => base(id, 'features', {
    features: [
      {
        name: '구독자 API 크레딧',
        what: ['Pro·Max 구독자에게 매달 API 크레딧이 지급됩니다.'],
        who: ['Pro, Max 요금제'],
        how: [{ text: 'Console에서 구독 계정으로 로그인합니다.' }],
        caution: ['남은 크레딧은 다음 달로 넘어가지 않습니다.'],
      },
      {
        name: '/usage 명령',
        what: ['사용량을 터미널에서 바로 봅니다.'],
        how: [{ text: '명령을 실행합니다.', code: '/usage' }],
      },
    ],
    ...over,
  }),
  compare: (id, over) => base(id, 'compare', {
    table: {
      tools: ['Basic Memory', 'SilverBullet', 'Docmost'],
      rows: [
        { label: '설치', values: ['uvx basic-memory', 'Docker', 'Docker'] },
        { label: '라이선스', values: ['AGPL-3.0', 'MIT', 'AGPL-3.0'] },
        { label: 'AI 연동', values: ['MCP 서버', '플러그인', '원문에 없음'] },
      ],
    },
    items: [
      { name: 'Basic Memory', summary: ['마크다운 노트를 MCP로 Claude에 붙입니다.'], bullets: ['로컬 파일'] },
      { name: 'SilverBullet', summary: ['브라우저에서 쓰는 마크다운 노트입니다.'] },
      { name: 'Docmost', summary: ['팀 위키입니다.'], bullets: ['실시간 협업'] },
    ],
    recommend: [
      { situation: 'Claude와 대화하며 노트를 쌓고 싶을 때', pick: 'Basic Memory', reason: 'MCP 서버로 바로 붙습니다.' },
      { situation: '팀 문서가 필요할 때', pick: 'Docmost', reason: '권한과 협업 기능이 있습니다.' },
    ],
    ...over,
  }),
  insight: (id, over) => base(id, 'insight', {
    what: ['하네스·루프·그래프 엔지니어링이라는 말이 나왔습니다.'],
    why: ['에이전트 설계의 단위가 바뀌고 있습니다.'],
    core: [{ heading: '하네스', paragraphs: ['모델을 감싸는 실행 환경입니다.'], bullets: ['도구', '권한'] }],
    judgment: { use: ['여러 단계 작업'], avoid: ['한 번의 질의'] },
    pitfalls: ['루프가 끝나지 않을 수 있습니다.'],
    ...over,
  }),
};

/** Sections each sample renders, in order (= TYPE_FORMATS with every optional section present). */
const ORDER = {
  guide: ['summary', 'audience', 'intro', 'setup', 'prompts', 'pricing', 'alternatives', 'cautions', 'sources', 'related'],
  features: ['summary', 'features', 'sources', 'related'],
  compare: ['summary', 'table', 'items', 'recommend', 'sources', 'related'],
  insight: ['summary', 'what-why', 'core', 'judgment', 'pitfalls', 'sources', 'related'],
};

module.exports = { samples, ORDER };

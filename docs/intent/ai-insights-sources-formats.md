# AI 인사이트 — 소스 전면 교체와 글 유형별 포맷

- 확정: 2026-11-25 (interview-me, 사용자 명시적 "yes")
- 기준 문서: `docs/intent/ai-insights.md` (1단계). **이 문서는 그 문서의 '소스' 표와 '아티클 구성'을 대체하고, 나머지(알림 → 팝업 → 체크 → 완료, 새 글 비활성, 관리자 수정 모드, 아침 7시 배치, Claude Code Sonnet 5.5 생성, 공개 사이트 구조, 비공개 데이터는 저장소 밖)는 그대로 유지한다.**
- 원래 요청 원문:
  - "동작은 잘해. 근데 내가 원하는건 https://www.gymcoding.co/articles/claude-new-features-api-credits-google-workspace-mods나 https://www.gymcoding.co/articles/open-source-tools-pdf-web-scraping-self-hosting 이런 정보를 얻고 싶어. 지금 가져오는 출처들은 이거랑 너무 거리가 멀어. 괴리감 어케 좁힐까"
  - "https://www.gymcoding.co/articles/claude-official-plugins-5-guide https://www.gymcoding.co/articles/basic-memory-silverbullet-docmost-second-brain-guide https://www.gymcoding.co/articles/aside-ai-browser-automation-guide https://www.gymcoding.co/articles/ruflo-claude-code-multi-agent-guide https://www.gymcoding.co/articles/harness-loop-graph-engineering-guide 이런 콘텐츠를 다루면좋겠어. 클로드, 코덱스, 새로운 툴, 방법론 등 말이야. 기존 원본 소스들을 모두 이에 맞춰 갈아 엎어도돼. 소스 출처를 다시 리스트업 해줘봐"

## 출발 상태
- 1단계(ai-insights.md)는 구현되어 동작한다(사용자: "동작은 잘해"). 코드: `server/ai/`(collect·feeds·generator·net·publish·store, 소스 설정 `server/ai/sources.json`), `scripts/ai-batch.mjs`, `server/admin.mjs` + `admin/`, 운영 문서 `deploy/ai-insights/README.md`. 비공개 데이터는 `AI_DATA_DIR`(기본 `~/.local/share/cs-study/ai-insights/`).
- 2026-11-25 배치 후보 5개 중 3개가 기업 사례(NAVER D2 2, OpenAI 고객 사례 iFood), 2개가 Claude Code 릴리스 원문이었다 → 원하는 글과 거리가 멀다.

## Why (괴리의 원인, 분석 결과)
원하는 글(GYMCODING) 7편을 분석했다:
| 글 | 소재 | 출처·발견 경로 |
|---|---|---|
| Claude 신기능 4가지 (11-19) | 구독자 API 크레딧, `/usage`, Google Workspace 사이드바, Mods | support.claude.com 도움말·릴리스 노트, platform.claude.com, code.claude.com 문서 |
| 유료 같은 무료 오픈소스 5가지 (11-12) | Stirling PDF, Maxun, Crawl4AI, Supabase CLI, Coolify | 각 GitHub 릴리스·공식 문서(출처 59곳) |
| Claude 공식 플러그인 5종 (10-21) | anthropics/knowledge-work-plugins | Anthropic 새 저장소·플러그인 마켓, support.claude.com |
| Basic Memory·SilverBullet·Docmost (10-16) | 세컨드 브레인 3종 비교·설치 | GitHub 저장소·릴리스·문서 |
| Aside 사용법 (09-28) | 새 AI 브라우저 | 제품 사이트·docs.aside.com |
| Ruflo (09-30) | Claude Code 멀티 에이전트 도구 | GitHub ruvnet/ruflo, code.claude.com |
| 하네스·루프·그래프 엔지니어링 (08-12) | 에이전트 설계 개념 | OpenAI Agents SDK 문서, LangGraph 문서, Anthropic "Building Effective Agents" |

공통점: **"새로 나온 것(공식 기능·플러그인·오픈소스 도구·AI 제품·개념)을 공식 문서 기준으로 설치하고 써 보는 법"**. 괴리의 원인은 (1) 이 소재의 원천(도움말 센터 릴리스 노트, 새 GitHub 저장소, 새 제품)이 소스에 없었고, (2) 원문 1건 = 글 1편 단위였으며(그쪽은 "N가지"로 묶음), (3) 선별이 "주제 관련성" 위주였다는 것.

## 1. 소스 전면 교체 (확정, 2026-11-25 모두 접속·데이터 확인)
"페이지 비교" = RSS가 없어 매일 받아 어제와 비교.

**A. Claude 공식 기능·플러그인**
- Claude 도움말 센터 릴리스 노트 — https://support.claude.com/en/articles/12138966-release-notes (페이지 비교, 날짜별 항목)
- Claude Code changelog 문서 — https://code.claude.com/docs/en/changelog (페이지 비교) + https://github.com/anthropics/claude-code/releases.atom
- Claude Platform 릴리스 노트 — https://platform.claude.com/docs/en/release-notes/overview (페이지 비교)
- claude.com 블로그 — https://www.claude.com/blog , Anthropic 뉴스룸 — https://www.anthropic.com/news (페이지 비교)
- Claude 플러그인 마켓 — https://claude.com/plugins (페이지 비교: 새 플러그인 감지)
- Anthropic GitHub 새 저장소 — https://api.github.com/orgs/anthropics/repos?sort=created

**B. Codex·ChatGPT**
- ChatGPT & Codex changelog — https://developers.openai.com/codex/changelog (페이지 비교)
- https://github.com/openai/codex/releases.atom
- OpenAI 뉴스 — https://openai.com/news/rss.xml (제품 발표 위주로 거름)
- OpenAI GitHub 새 저장소 — https://api.github.com/orgs/openai/repos?sort=created

**C. Gemini**
- https://github.com/google-gemini/gemini-cli/releases.atom
- Gemini 앱 업데이트 — https://gemini.google/release-notes/ (페이지 비교, 한국어)
- Google 블로그 Developer tools — https://blog.google/technology/developers/rss/
- Google Developers Blog — https://developers.googleblog.com/feeds/posts/default

**D. 새 오픈소스 도구**
- GitHub 검색 API — 키워드("claude code", "codex", "agent skill", MCP 등)로 최근 2주 안에 생기고 별이 빠르게 는 저장소. 예: `https://api.github.com/search/repositories?q=claude+code+in:name,description+created:>YYYY-MM-DD&sort=stars`. 잡음이 많다(예: topic:mcp 1위가 "앱 전체를 Rust로 다시 쓰기") → 선별 단계에서 걸러야 한다. 비로그인 API는 시간당 60회 제한(하루 1회 배치엔 충분).
- GitHub Trending — https://github.com/trending?since=daily (페이지)
- awesome-mcp-servers 새 항목 — https://github.com/punkpeye/awesome-mcp-servers/commits/main.atom ("Add …" 커밋만)
- awesome-claude-code 새 항목 — https://github.com/hesreallyhim/awesome-claude-code (커밋 피드는 자동 갱신 커밋이 많아 README 비교로)
- Show HN — https://hnrss.org/show
- GeekNews — https://news.hada.io/rss/news , GeekNews Show — https://news.hada.io/show (RSS 없음, 페이지)

**E. 새 AI 제품**
- Product Hunt — https://www.producthunt.com/feed (AI 제품만 거름)

**F. 방법론**
- Anthropic Engineering — https://www.anthropic.com/engineering (페이지 비교, 기존 유지)
- Simon Willison — https://simonwillison.net/atom/everything/ (기존 유지)
- Latent Space — https://www.latent.space/feed (기존 유지)
- LangChain 블로그 — https://blog.langchain.com/rss.xml (신규)

**빼는 것(확정)**: 기업 사례 전부(토스, LY, NAVER D2, 뱅크샐러드, OpenAI 고객 사례, Claude 고객 사례), Gemini API changelog(Google 블로그와 겹침), GeekNews Weekly(일간과 겹침), HN 프런트페이지(Show HN으로 대체). 유튜브·요즘IT·X는 계속 제외.

## 2. 선별은 느슨하게 (확정)
- 대상은 AI 전반. Claude·Codex·Gemini로 바로 써 볼 수 있는 것에 한정하지 않는다. "새로 나왔고 써 볼 거리가 있는가"를 우선하되 그 외 인사이트도 후보에 오른다.
- 강하게 거는 것은 사용자가 나중에 요청하면 한다.
- 하루 후보는 그대로 **5개**.

## 3. 글 유형 4가지와 유형별 포맷 (확정)
| 유형 | 언제 | 포맷(섹션 순서) |
|---|---|---|
| **설치·사용법 가이드** | 새 도구·플러그인·제품 | 이런 분께 → 무엇이고 왜 지금 → 설치·설정 → 바로 써 보는 프롬프트 → 요금·조건 → 대안·언제 쓰지 말까 → 주의점 |
| **신기능 정리** | 공식 릴리스 노트 묶음 (예: "Claude 신기능 N가지") | 기능마다: 무엇이 바뀌었나 → 누가 쓸 수 있나(요금제·버전) → 켜는 법 → 주의 |
| **비교** | 같은 쓰임새 도구 여러 개 (예: 세컨드 브레인 3종) | 비교표 → 항목별 요약 → 상황별 추천 |
| **인사이트** | 방법론·개념·트렌드 | 기존 8단(무엇이 나왔나/왜 중요한가 → 핵심 내용 → 판단 → 함정 …) 그대로. 판단·함정은 원문 근거 있을 때만 |

- **공통**: 맨 위 3줄 요약, 오른쪽 고정 목차, 출처(원문 링크 전부), 함께 보면 좋은 인사이트. 목록 카드 맨 아래 출처 링크 유지. 목록 카드·글 맨 위에 **유형 태그**.
- **유형 지정**: AI가 후보를 만들 때 정해 팝업에 태그로 보여 준다. 사용자가 체크할 때 **드롭다운으로 바꿀 수 있다**. 바꾼 유형의 포맷으로 생성한다.
- **묶음 후보**: 신기능 정리·비교 유형은 여러 원문을 후보 하나로 묶을 수 있다(예: 같은 주 Claude 릴리스 노트 항목들 → "Claude 신기능 N가지").
- **설치 명령·프롬프트**: 공식 문서·README에 있는 것만 쓴다. 글에 "공식 문서 기준, 직접 실행 확인 안 함"을 표시한다.
- 형식 검사(`scripts/validate-content.mjs`)를 유형별 섹션 순서까지 검사하도록 갱신한다.

## 4. 그대로 유지
알림 → 팝업 → 체크 → 완료 흐름, 새 글 비활성, 관리자 수정 모드, 아침 7시(KST) 배치, Claude Code 헤드리스 Sonnet 5.5(`claude-sonnet-5-5`) 생성, 공개 사이트 구조, 비공개 데이터는 저장소 밖, 소스 차단 우회 금지. **이미 생성된 글은 그대로 둔다**(유형이 없으면 '인사이트'로 취급).

## Success (확인 방법)
- (a) 새 소스 목록으로 배치를 한 번 돌리면 후보 5개가 나오고 각 후보에 유형 태그가 붙는다. 원천이 기업 사례 쪽에 쏠리지 않는다. → 실행 결과(후보 파일·로그)로 확인.
- (b) 팝업에서 유형을 드롭다운으로 바꿀 수 있고, 바꾼 유형의 포맷으로 생성된다. → 수용 테스트(가짜 생성기).
- (c) 네 유형 각각의 아티클이 정해진 섹션 순서로 나온다. → 수용 테스트 + `npm run validate`.
- (d) 사용자가 일주일 써 보고 "GYMCODING에서 얻던 종류의 정보가 온다"고 판단. → 플레이테스트.
- 기존 수용 테스트·validate 통과 유지.

## Out of scope
- 선별을 강하게 거는 것(사용자가 나중에 요청 시)
- 유튜브·요즘IT·X 수집
- 사용 후기·가이드 페이지(2단계)
- 직접 설치해 검증하는 자동화
- 유형 5개 이상

## 인터뷰에서 확정된 결정 (질문 → 답)
1. 기존 사례·방법론 소스를 어떻게? → 원하는 콘텐츠(GYMCODING 5편 예시: 공식 플러그인, 세컨드 브레인 도구, AI 브라우저, 멀티 에이전트 도구, 에이전트 설계 개념)에 맞춰 기존 소스를 전부 갈아엎어도 된다. Claude·Codex·새 도구·방법론.
2. 소스 리스트업 → A~F 목록 제시(이 문서 1절).
3. 선별·포맷? → 선별은 느슨하게(필요하면 나중에 강하게 요청). 다섯 글에 국한하지 말 것. 포맷은 고정이 아니라 글 유형별로 정해 두고 맞춰 쓴다(설치 = 설치 포맷, 단순 인사이트 = 기존 포맷).
4. 유형 몇 가지·누가 정하나? → 네 가지(설치·사용법 / 신기능 정리 / 비교 / 인사이트). AI가 정하고 팝업 드롭다운으로 바꿀 수 있다.
5. 정리안의 가정(후보 5개 유지, 묶음 후보, 공식 문서 명령만 쓰고 표시, 기존 글 유지) → yes.

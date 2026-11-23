# NEON(gemini-4-neon-high) 읽기 전용 검수 원문 — 2026-11-23, 체험형 틀 + inc-002 구현

읽기 전용으로 변경 파일 전체와 기준 문서([quest-experiential-format.md](file:///srv/orca/cs-study/docs/intent/quest-experiential-format.md), [CLAUDE.md](file:///srv/orca/cs-study/CLAUDE.md), [decisions.md](file:///srv/orca/cs-study/docs/decisions.md))를 대조 검수했습니다. 파일은 수정하지 않았습니다.

---

## 높음 (High)

### 1. [버그 · 시각 자료 누락] 차트 `clip-path` 애니메이션이 중복 `0건` 수평선을 영구적으로 잘라 보이지 않게 만듦
- **위치**: [quest.css](file:///srv/orca/cs-study/public/styles/quest.css#L940-L948), [timeseries.js](file:///srv/orca/cs-study/public/js/exp/timeseries.js#L73-L80)
- **근거**:
  - `.ts-line.is-animated`가 SVG `<polyline>` 자체에 `animation: ts-reveal 900ms ease-out both` (`to { clip-path: inset(0 0 0 0); }`)를 적용합니다.
  - SVG 요소에 적용된 `clip-path: inset(...)`의 기준 박스는 stroke 폭을 제외한 `fill-box`(`getBBox()`)입니다.
  - `inc-002`의 중복 `0건` 결과 4개(`A|idem-key`, `A|retry-off`, `A|unique`, `B|unique` — `current: [0, 0, 0, 0]`)처럼 y값이 모두 동일한 수평 `<polyline>`은 `getBBox().height === 0`이 되어, `animation-fill-mode: both` 때문에 애니메이션이 끝난 뒤에도 선 전체가 높이 0px로 잘려 보이지 않습니다(HTML `.ts-dot` 점만 남음). 수평이 아닌 선도 상·하단 극값에서 stroke 절반이 잘립니다.
  - e2e 테스트([flow.spec.cjs](file:///srv/orca/cs-study/tests/acceptance/flow.spec.cjs#L134))는 `.ts-line`의 DOM 개수만 확인하므로 검출되지 않습니다.

### 2. [버그 · 접근성/UX] 시퀀스 컨트롤이 매 스텝·매 틱(650ms)마다 재생성되어 키보드 포커스가 소실됨
- **위치**: [sequence.js](file:///srv/orca/cs-study/public/js/exp/sequence.js#L103-L139)
- **근거**:
  - `render()`가 호출될 때마다 `clear(controls)`로 `재생/정지`, `다음`, `전체`, `처음` 버튼 DOM을 통째로 제거하고 다시 생성합니다.
  - 키보드 사용자가 `다음` 버튼에 포커스한 채 Enter/Space로 스텝을 넘기면 매 클릭마다 포커스가 `document.body`로 유실되어 16스텝을 진행하려면 매번 다시 Tab 이동해야 합니다. 자동 재생(`stepMs = 650`) 중에도 650ms마다 버튼이 재생성되어 `정지` 버튼을 키보드로 조작하기 어렵습니다.

### 3. [저장소 규칙 위반 · intent 공통 틀 미달] `inc-002` 전용 문구와 가정이 공용 퀘스트 뷰 JS에 하드코딩됨
- **위치**: [incident.js](file:///srv/orca/cs-study/public/js/views/incident.js#L331), [incident.js](file:///srv/orca/cs-study/public/js/views/incident.js#L214), [incident.js](file:///srv/orca/cs-study/public/js/views/incident.js#L484)
- **근거**:
  - `incident.js:331`: 결과 시퀀스 소제목 `'이 선택에서 재시도 하나가 지나가는 길'`이 JS에 하드코딩되어 있습니다. [CLAUDE.md](file:///srv/orca/cs-study/CLAUDE.md#L12) 및 [quest-experiential-format.md](file:///srv/orca/cs-study/docs/intent/quest-experiential-format.md#L37)의 **"사건 텍스트는 JSON에만(JS 하드코딩 금지)"** 규칙 위반이며, 4개 영역 공통 틀([quest-experiential-format.md](file:///srv/orca/cs-study/docs/intent/quest-experiential-format.md#L7), [L33](file:///srv/orca/cs-study/docs/intent/quest-experiential-format.md#L33))에도 맞지 않습니다. 지면 검증본 `inc-003`(OS OOM Killer)을 이 뷰로 띄우면 재시도와 무관한 사건인데도 `"이 선택에서 재시도 하나가 지나가는 길"`이 출력됩니다.
  - `incident.js:214`: `'네 지표를 다 봤다면: 정리 보기'` — intent([L20](file:///srv/orca/cs-study/docs/intent/quest-experiential-format.md#L20))와 스키마([experience-schema.mjs](file:///srv/orca/cs-study/scripts/lib/experience-schema.mjs#L162))는 지표 **3~4개**를 허용하지만 4개로 고정되어 있습니다.
  - `incident.js:484`: `` `${...} · 시나리오 A와 B 나란히` `` — 스키마([experience-schema.mjs](file:///srv/orca/cs-study/scripts/lib/experience-schema.mjs#L215-L221))는 임의의 ID 2개를 허용하지만 `'A'`, `'B'`를 하드코딩했습니다.

---

## 중간 (Medium)

### 4. [가상 수치 불일치 · inc-002.json] 시나리오 A 조건("설정 변경 반영까지 3일")과 `A|retry-off` 결과("적용까지 1일") 모순
- **위치**: [inc-002.json](file:///srv/orca/cs-study/content/incidents/inc-002.json#L201) vs [inc-002.json](file:///srv/orca/cs-study/content/incidents/inc-002.json#L281), [L286](file:///srv/orca/cs-study/content/incidents/inc-002.json#L286), [L325](file:///srv/orca/cs-study/content/incidents/inc-002.json#L325)
- **근거**:
  - 시나리오 A 조건(`L201`)은 `"제휴사 A: 이번 주 배포에 헤더 추가·설정 변경 가능 (반영까지 3일)"`이라고 명시합니다.
  - 그러나 `retry-off`는 `"whoChanges": "제휴사(설정 변경)"`(`L179`)인데도 `A|retry-off`의 `short`(`L281`)와 `stats[3]`(`L286`)은 `"1일"`(`note: "제휴사 설정 변경"`)로 되어 있습니다. 같은 제휴사 변경을 요구하는 `A|idem-key`(`L226`) 및 `A|unique`의 제휴사 해석 변경(`L341`)은 모두 `3일`을 쓰고 있어 시나리오 조건과 결과 통계가 직접 충돌합니다.

### 5. [가상 수치 불일치 · inc-002.json] `5xx 응답 비율`(0.09~0.12%)과 "모두 성공" 해설 및 `지급 = 고유 거래 + 재시도` 산식 충돌
- **위치**: [inc-002.json](file:///srv/orca/cs-study/content/incidents/inc-002.json#L71-L72), [L81](file:///srv/orca/cs-study/content/incidents/inc-002.json#L81) vs [L93-L94](file:///srv/orca/cs-study/content/incidents/inc-002.json#L93-L94), [L113-L115](file:///srv/orca/cs-study/content/incidents/inc-002.json#L113-L115)
- **근거**:
  - `error-rate` 차트는 오늘 `0.09~0.12%`, 어제 `0.08~0.12%`의 5xx를 보여 줍니다(구간당 ~2,000건 기준 매 구간 약 2건, 1시간 약 12건의 5xx 발생; 14:00 구간 2,010건에서 `0.11%`는 `2.21건`으로 정수 오류 건수 비율로도 맞지 않음).
  - 반면 바로 아래 `reading`(`L81`)은 `"서버는 오늘 들어온 지급 요청을 모두 '성공'으로 끝냈다."`고 단정하고, `grants-vs-unique`(`L113-L115`)·`retries`(`L93-L94`)에서도 어제 전 구간 및 오늘 14:00·14:50을 포함해 5xx로 인한 미지급·재시도가 **0건**(`지급 건수 === 고유 거래번호 + 재시도`)으로 정확히 일치합니다.
  - 5xx가 포인트 서버의 다른 API 트래픽을 포함한 값이라면 지표 라벨/해설에 범위를 구분해야 하고, 지급 API 기준이라면 `0%`여야 수치가 맞습니다.

### 6. [버그 · 레이아웃] `explored-table` 헤더에서 `white-space: nowrap`이 `overflow-wrap: anywhere`를 무력화함
- **위치**: [quest.css](file:///srv/orca/cs-study/public/styles/quest.css#L1670-L1688)
- **근거**:
  - `.explored-table`은 `table-layout: fixed; min-width: 560px`로 4개 선택지 열이 각 ~118px 폭을 갖는데, `th`에 `overflow-wrap: anywhere`와 `white-space: nowrap`이 함께 선언되어 있습니다(`L1685-L1687`). `nowrap`이 줄바꿈을 막기 때문에 `inc-003`의 `"다이렉트 한도 낮추기"`, `"필터 수정 (버퍼 해제)"`처럼 긴 옵션 라벨이 옆 열 헤더와 겹칩니다.

### 7. [버그 · 상태/UX] `metrics-takeaway-toggle`·`finish-btn` 클릭 시 전체 `render()`로 사용자 상태가 초기화됨
- **위치**: [incident.js](file:///srv/orca/cs-study/public/js/views/incident.js#L213), [incident.js](file:///srv/orca/cs-study/public/js/views/incident.js#L414-L419)
- **근거**:
  - 지표 단계에서 `정리 보기`를 클릭하면 전체 `render()`가 실행되어 사용자가 펼쳐 둔 `"오늘은 어떻게 읽히나"` / `"수치 표로 보기"` `<details>`가 전부 닫히고 차트 4개의 애니메이션이 처음부터 다시 재생됩니다.
  - 결과 단계에서 `정리하고 마치기`를 클릭하면 전체 `render()`가 `outcome-seq` 자동 재생과 통계 카운트업을 처음부터 다시 시작합니다.

### 8. [버그 · 디자인 명세 미달] 터치 타깃 44px 미달 및 다크 모드 버튼 명도 대비 부족
- **위치**: [quest.css](file:///srv/orca/cs-study/public/styles/quest.css#L46-L47), [L509](file:///srv/orca/cs-study/public/styles/quest.css#L509), [L551](file:///srv/orca/cs-study/public/styles/quest.css#L551), [L825](file:///srv/orca/cs-study/public/styles/quest.css#L825), [L1067](file:///srv/orca/cs-study/public/styles/quest.css#L1067), [L1089-L1091](file:///srv/orca/cs-study/public/styles/quest.css#L1089-L1091), [L1308](file:///srv/orca/cs-study/public/styles/quest.css#L1308), [L1446](file:///srv/orca/cs-study/public/styles/quest.css#L1446), [L1458-L1461](file:///srv/orca/cs-study/public/styles/quest.css#L1458-L1461)
- **근거**:
  - [SPEC.md](file:///srv/orca/cs-study/docs/spec/SPEC.md#L3), [L158](file:///srv/orca/cs-study/docs/spec/SPEC.md#L158)(유효 디자인 규칙)은 터치 타깃 44px와 라이트/다크 지원을 요구하지만, 새 퀘스트 버튼·탭·링크가 32~40px입니다(`.exp-back-link` 40px, `.exp-step-pill` 36px, `.seq-btn` 38px, `.opt-tab` 38px, `.exp-concept-chip` 34px, `summary` 32px).
  - 다크 모드에서 흰 글자(`#FFFFFF`) + `--q-orange: #FF7847`(`.opt-tab.is-active`, `.seq-btn-primary.is-playing`) 대비는 **2.61:1**, 흰 글자 + `--q-blue: #7692FF`(`.btn-quest-primary`, `.seq-btn-primary`) 대비는 **2.87:1**로 WCAG AA(4.5:1)에 크게 미달합니다.

---

## 낮음 (Low)

### 9. [보안 · 방어 심층화] `store.js`의 `__proto__` 키 허용 및 `sources[].url` 스킴 미검증, `router.js` 디코드 예외 미처리
- **위치**: [store.js](file:///srv/orca/cs-study/public/js/store.js#L37), [L60-L71](file:///srv/orca/cs-study/public/js/store.js#L60-L71), [L150-L155](file:///srv/orca/cs-study/public/js/store.js#L150-L155) · [validate-content.mjs](file:///srv/orca/cs-study/scripts/validate-content.mjs#L79-L129) · [learn-topic.js](file:///srv/orca/cs-study/public/js/views/learn-topic.js#L253-L258) · [router.js](file:///srv/orca/cs-study/public/js/router.js#L33)
- **근거**:
  - `store.js:37`의 `ID_RE = /^[A-Za-z0-9_-]{1,40}$/`가 `__proto__`·`constructor`·`toString`을 허용해 일반 객체 `quest = {}`에 대입할 때 프로토타입 변조가 가능하고, `getQuestStatus(state, 'toString')`가 `'in-progress'`를 반환합니다(로컬 `localStorage` 한정이라 위험도는 낮음).
  - `learn-topic.js:254`는 `src.url`을 `href`에 직접 바인딩하지만 `validate-content.mjs`가 `https?://` 스킴을 검사하지 않습니다(신뢰 정적 콘텐츠라 위험도는 낮음).
  - `router.js:33, 45, 52`는 잘못된 `%` 인코딩 해시(`#/incident/%E0%A4%A`)에서 `decodeURIComponent`가 `try/catch` 없이 `URIError`를 던져 라우터 초기화를 중단시킵니다.

### 10. [버그 · 검사기 안정성] `experience-schema.mjs`가 `branch: null` 등 null 입력 시 검증 오류 대신 크래시
- **위치**: [experience-schema.mjs](file:///srv/orca/cs-study/scripts/lib/experience-schema.mjs#L85-L86), [L144](file:///srv/orca/cs-study/scripts/lib/experience-schema.mjs#L144), [L148-L151](file:///srv/orca/cs-study/scripts/lib/experience-schema.mjs#L148-L151), [L238-L239](file:///srv/orca/cs-study/scripts/lib/experience-schema.mjs#L238-L239)
- **근거**: 분기가 없는 사건 JSON에 `"branch": null`을 넣으면 `sys.branch !== undefined`를 통과한 뒤 `sys.branch.from`에서 `TypeError`로 종료됩니다(`lanes`/`nodes`/`outcomes` 배열 내 `null` 요소도 동일).

### 11. [수치/표시 미세 불일치 및 `inc-003` 지면 검증본 참고]
- **위치**: [inc-002.json](file:///srv/orca/cs-study/content/incidents/inc-002.json#L400), [L431](file:///srv/orca/cs-study/content/incidents/inc-002.json#L431), [L434](file:///srv/orca/cs-study/content/incidents/inc-002.json#L434), [L610](file:///srv/orca/cs-study/content/incidents/inc-002.json#L610), [L644](file:///srv/orca/cs-study/content/incidents/inc-002.json#L644) · [sequence.js](file:///srv/orca/cs-study/public/js/exp/sequence.js#L17-L24) · [experience.json](file:///srv/orca/cs-study/docs/incidents-wip/inc-003/experience.json#L71-L86), [L778](file:///srv/orca/cs-study/docs/incidents-wip/inc-003/experience.json#L778), [L793](file:///srv/orca/cs-study/docs/incidents-wip/inc-003/experience.json#L793)
- **근거**:
  - `A|reconcile`, `B|reconcile` 시퀀스(`L434`, `L644`)는 배치가 2,210건을 자동 회수하고 이미 사용된 190건만 고객 안내한다고 설명하지만, `stats[2]`(`"사람이 바로잡을 건"`)는 전체 `143건`/`2,400건`으로 표기되어 자동 회수분까지 수작업처럼 읽힐 여지가 있습니다.
  - `reconcile`의 `t=45415000`(`14:23:05` + `12시간 36분 55초` = 익일 `03:00:00`)은 `sequence.js:19`의 `Math.floor` 초 절사로 `+12시간 36분`(02:59:05)으로 표시되고, 5초 뒤(`45420000`)에 `+12시간 37분`으로 1분 뜁니다.
  - 비공개 지면 검증본 `inc-003/experience.json`에서 `A|cap-direct`의 `short`(`L778`, `"35분 뒤 업로드 실패 · 1분"`)와 `stats[3]`(`L793`, `"10분"`)이 다릅니다. 또한 `inc-003`처럼 `xLabels`가 14개인 차트는 [quest.css](file:///srv/orca/cs-study/public/styles/quest.css#L986-L998)에서 모바일/2열 카드 폭에서 x축 라벨이 줄바꿈·충돌합니다.

### 12. [정리 누락] 제거 범위 이후 남은 미사용 v0.3 데드 코드
- **위치**: [dom.js](file:///srv/orca/cs-study/public/js/ui/dom.js#L91-L95)(`lockIconSvg`), [base.css](file:///srv/orca/cs-study/public/styles/base.css#L400-L457)(`.term-popover*`), [quest.css](file:///srv/orca/cs-study/public/styles/quest.css#L21-L25), [L304-L320](file:///srv/orca/cs-study/public/styles/quest.css#L304-L320), [L336-L340](file:///srv/orca/cs-study/public/styles/quest.css#L336-L340), [L380-L384](file:///srv/orca/cs-study/public/styles/quest.css#L380-L384), [L410-L414](file:///srv/orca/cs-study/public/styles/quest.css#L410-L414)(`.stage-status-locked`, `--trace-*` 등)
- **근거**: 런타임 영향은 없으나 기존 잠금 자리·용어 팝오버·트레이스 보드 제거 이후 남은 미사용 코드입니다.

---

## 기준 문서 점검 요약 (Out of scope · 기타 수치)
- **Out of scope 위반**: **없음**. AI 틀, 일반 학습 면접형 개편, 원인 단계 객관식·갈림길, 서술 칸, 판정·점수·도움 구분, 퀘스트의 역량 점수 반영, 조건 조합 토글·3번째 시나리오, 두 번째 사건의 `content/` 반영 모두 포함되지 않았고 스키마·테스트로 차단되어 있습니다.
- **제거 범위 & 저장소 규칙**: `inc-001`·`inc-003`·잠금 단계·구 채점/보드 파일 제거, `decisions.md` 2026-11-23 반영, `relatedIncidents` 정리, 정적 서빙·의존성 0·외부 요청 0·`HOST`/`PORT` 바인딩·비공개 초안 `dist/` 제외([build-dist.mjs](file:///srv/orca/cs-study/scripts/build-dist.mjs)) 모두 정상입니다(단, 위 **높음 #3** JS 하드코딩 제외).
- **그 외 `inc-002.json` 수치 정합성**: 2026-11-24(화) 요일, p99 vs 타임아웃 비율 1% 경계(14:10 0.70%→2.9초, 14:20~14:40 1.54~2.60%→3.4~3.8초), `retries` 합계 143건 및 시나리오 A 누적 `[14, 60, 112, 143]`, 시나리오 B 구간별 최대 4.5%(900/20,000)·누적 `[280, 1100, 2000, 2400]`, `cause` 시퀀스 시각(`4035ms≈4.0초`, `338ms≈0.34초`, `3000+5000=8000ms`), 익일 03:00 오프셋(`45,415,000ms`), `2400 - 190 = 2210`, `2400 / 143 ≈ 17배`는 모두 정확히 맞습니다.

---

## 처리 (Claude, 2026-11-23)
1. 반영 — 현재·보조 계열을 별도 overlay `<svg>`에 두고 그 요소(HTML 상자)에 clip 애니메이션. Chromium에서는 원래도 보였지만, 명세상 fill-box 기준인 브라우저 대비. e2e D에 overlay 확인 추가.
2. 반영 — 컨트롤을 한 번만 만들고 속성만 갱신. 비활성화될 버튼에 포커스가 있으면 재생 버튼으로 옮김. e2e C에 키보드 포커스 유지 확인 추가.
3. 반영 — 결과 흐름 제목을 일반 문구("이 선택에서 흐름이 어떻게 바뀌나")로, 지표 수·시나리오 ID는 JSON에서 읽음.
4. 반영 — 시나리오 A 조건을 "설정 변경 1일, 코드 변경 3일"로 고침(결과 수치는 그대로 맞음).
5. 반영 — 5xx 지표를 "포인트 서버 전체 API"로 명시하고, 지급 API의 5xx는 0건이라고 해설에 적음.
6. 반영 — `white-space: nowrap` 제거.
7. 반영 — 정리 보기·마치기는 해당 줄만 교체(전체 재렌더 없음). e2e B에 열린 details 유지 확인 추가.
8. 반영 — 퀘스트 새 컨트롤 최소 높이 44px, 다크 모드에서 밝은 강조색 버튼 글자를 어두운 색으로.
9. 반영 — store의 예약 키 거부·`Object.hasOwn`, 라우터 디코드 예외 처리, 주제 출처 URL https 검사.
10. 반영 — 검사기가 null 항목을 오류로 보고(크래시 없음), 입력을 바꾸지 않음. 단위 테스트 추가.
11. 반영 — 대사 결과의 "사람이 바로잡을 건"을 회수 못 한 건(11/190)으로 바꾸고 자동 회수 수를 주석에. 1시간 이상 시각은 분 반올림. inc-003 초안 불일치 수정, x축 라벨 8개 초과 시 솎아 표시.
12. 반영 — lockIconSvg, 용어 팝오버 CSS, 트레이스 색, 잠금 단계 CSS 제거.

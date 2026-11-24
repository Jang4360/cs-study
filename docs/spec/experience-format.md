# 체험형 퀘스트 형식 `experience-v1`

> 확정 의도: docs/intent/quest-experiential-format.md (2026-11-23). OS·네트워크·인프라·DB 공통. AI 영역은 따로 잡는다.
> 검사기: `scripts/lib/experience-schema.mjs` (`npm run validate`가 content/ 의 모든 사건에 적용).
> 초안 검사: `node scripts/validate-content.mjs --experience docs/incidents-wip/<id>/experience.json`

## 진행 흐름 (화면 = `public/js/views/incident.js`)

| 단계 | JSON | 학습자가 하는 일 | 판정 |
|---|---|---|---|
| 1 상황 | `briefing` | 브리핑·시스템 구성 읽기 | 없음 |
| 2 지표 읽기 | `metrics.items[3..4]` | 한 화면에 지표 하나(좌우 화살표). 평소(`baseline`)와 지금(`current`)을 겹친 차트에 `chart.story` 주석이 단계별로 붙는다. 지표마다 뜻·정상 범위·벗어나면 의심할 것 | 없음 (입력 칸 없음) |
| 3 흐름으로 원인 | `cause.sequence` | 생명선 두 개 시퀀스 다이어그램 재생(갈림길 없음), 끝나면 `cause.takeaway` | 없음 (`choices`/`answer` 금지) |
| 4 해결안 | `decision.options[2..4]` | 하나 골라 돌려 보기 | 없음 (`correct`/`score` 금지) |
| 5 결과 돌려 보기 | `scenarios[2]` × `options` → `outcomes` | 시나리오 전환, 선택지 전환, 같은 선택지를 두 시나리오에서 나란히 비교 | 없음 (`verdict`/`best` 금지) |

기록: `localStorage csq:v2` 의 `quest[<id>] = { step, scenario, option, compare, explored[], startedAt, finishedAt }` 뿐. 역량 점수에 반영하지 않는다.

## 시각 자료 두 가지 (모든 단계가 이것만 쓴다)

**시계열 `chart`** (`public/js/exp/timeseries.js`)
```json
{ "title": "(결과 차트는 필수)", "unit": "ms", "xLabels": ["14:00", "14:10"], "yMin": 0, "yMax": 5500,
  "series": [ { "label": "어제 같은 시각", "role": "baseline", "values": [780, 810] },
              { "label": "오늘", "role": "current", "values": [800, 2900] },
              { "label": "(선택) 보조 계열", "role": "alt", "values": [0, 0] } ],
  "thresholds": [ { "value": 3000, "label": "제휴사 타임아웃 3초" } ] }
```
- `values` 길이 = `xLabels` 길이, 모든 값·기준선은 `yMin..yMax` 안. `current` 계열 1개 필수, 지표 차트는 `baseline` 필수.
- 비교 대상은 사건에 맞게 고른다: 어제 같은 시각(inc-002), 같은 서비스의 다른 서버(inc-003 초안), 조치 없음(결과 차트).
- 색: `baseline` = 회색, `current` = 파란 실선, `alt` = 파란 점선. 캡션에서 선을 부를 때 이 말을 쓴다.

**설명 단계 `chart.story`** (공개 사건은 필수, 초안은 생략 가능 — 2026-11-24 docs/intent/ui-calm-explanatory-motion.md)
```json
"story": [
  { "caption": "회색 선은 어제, 파란 선은 오늘이다.", "marks": [] },
  { "caption": "14:30 구간이 3,800ms로 가장 높다.", "marks": [
      { "type": "point", "series": "current", "index": 3, "value": 3800, "label": "3,800ms", "tone": "problem" },
      { "type": "gap", "index": 3, "from": "baseline", "to": "current", "value": 2980, "label": "어제보다 +2,980ms" } ] },
  { "caption": "...", "marks": [ { "type": "threshold", "value": 3000, "tone": "problem" },
                                 { "type": "span", "from": 2, "to": 4, "label": "3초 초과" } ] }
]
```
- 2~6단계. 화면: 카드가 보이면 선을 그린 뒤 1.5초에 한 단계씩, 주석은 누적되고 캡션은 바뀐다. 멈춤·한 칸·다시 보기. 감속 선호면 전부 한 번에, 캡션은 목록.
- `point.value` = 그 계열의 `values[index]`, `gap.value` = `to - from`(`from`/`to`는 계열 역할 또는 기준선 값), `threshold.value` = `thresholds` 중 하나. 검사기가 정확히 맞는지 본다. 기준선은 어느 단계에서든 한 번은 나와야 그려진다.
- `tone`: `data`(기본, 파랑) · `ok`(초록) · `problem`(빨강). 기준선 주석의 기본은 회색.

**흐름 `sequence`** (`public/js/exp/sequence.js`)
```json
{ "t0": "14:23:05.000", "lanes": [ { "id": "partner", "label": "제휴사 A" } ],
  "steps": [ { "t": 0, "from": "partner", "to": "gw", "kind": "request", "label": "..." } ] }
```
- 레인 2~6개(폰 폭). `t`는 t0부터의 ms, 순서대로. `kind`: request · response · commit · error · timeout. `from == to`면 그 레인의 표식(판단·커널 조치 등).
- 표시 시각: 1분 미만 `+3.000초`, 1시간 미만 `+30분`, 그 이상 `+12시간 36분`.
- `parties` (공개 사건은 필수): `{ "left": { "label": "제휴사 A (요청하는 쪽)", "lanes": ["partner"] }, "right": { "label": "우리 시스템 (응답하는 쪽)", "lanes": ["gw", "server", "db"] } }`. 모든 레인이 정확히 한쪽에 속한다. 두 쪽을 오가는 단계는 생명선 사이 화살표, 한쪽 안의 단계(DB 커밋, 알림 호출, 타임아웃 판단)는 그쪽 생명선 옆 메모로 그린다.
- 재생: 카드가 보이면 1.5초에 하나씩, 카드 안에서 스크롤되며 새 항목을 따라간다(위로 스크롤하면 따라가기를 멈춘다). 멈춤·한 칸·다시 보기.

## 결과 `outcomes[]` — 시나리오 × 선택지마다 정확히 1개

`headline` · `short`(갈래 표에 쓰는 한 줄) · `stats[]`(개수 = `statLabels`, 숫자면 카운트업, 문자열이면 그대로, `tone` ok/warn/neutral은 색일 뿐 판정 아님) · `chart` · `sequence` · `gains[]` · `costs[]` · `fitsWhen`.
같은 선택지의 두 시나리오 `headline`이 같으면 검사기가 실패시킨다(시나리오를 바꾸면 결과가 달라져야 한다).

## 새 사건을 만들 때

1. 초안은 `docs/incidents-wip/<id>/experience.json` 에 쓴다. `--experience` 로 형식 검사.
2. 수치 정합성을 스크립트나 테스트로 확인한다(합계, 비율, 타임스탬프 순서, RSS = 힙 + 힙 밖 등). inc-002 예: `tests/acceptance/content-consistency.test.mjs`.
3. 시나리오 2개는 **유리한 선택지가 서로 달라지도록** 조건(누가 바꿀 수 있나, 규모, 시간 제약, 기능 요구)을 고른다.
4. 다 맞으면 `content/incidents/<id>.json` 으로 옮기고 `catalog.json quest.stages` 에 `{ id, file }` 를 추가한다. content/ 에 있으나 catalog에 없는 사건 파일은 검사기가 실패시킨다.

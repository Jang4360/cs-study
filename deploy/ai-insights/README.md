# AI 인사이트 — OCI-1 실행 (docs/intent/ai-insights.md, 소스·글 유형: docs/intent/ai-insights-sources-formats.md)

공개 사이트(OCI-2, `dist/`)에는 관리자 기능이 없다. 배치와 관리자 서버는 **OCI-1에서만** 돈다.

| 무엇 | 어디 | 언제 |
|---|---|---|
| 매일 배치 `scripts/ai-batch.mjs` | `run-batch.sh` | cron `0 22 * * *` (UTC 22:00 = KST 07:00) |
| 관리자 서버 `server/admin.mjs` | `admin-watchdog.sh` → http://100.111.173.69:8792/admin/ (Tailscale) | cron `@reboot` + 1분마다 살아 있는지 확인 |

OCI-1은 sudo가 없어 systemd 대신 cron을 쓴다(brain-watchdog과 같은 방식). 설치된 cron 줄:

```
0 22 * * * /srv/orca/cs-study/deploy/ai-insights/run-batch.sh
@reboot sleep 60 && /srv/orca/cs-study/deploy/ai-insights/admin-watchdog.sh
* * * * * /srv/orca/cs-study/deploy/ai-insights/admin-watchdog.sh
```

## 비공개 데이터 (저장소 밖)
`AI_DATA_DIR` 기본값 `~/.local/share/cs-study/ai-insights/` — 저장소가 공개라서 저장소 안에 두지 않는다.
- `notifications/<날짜>.json` 알림(후보 5개 이하) · `articles/<id>.json` 모든 글(활성·비활성·검토 대기)
- `order.json` 카드 순서 · `seen.json` 이미 올린 항목 · `snapshots/` 피드 없는 페이지의 어제 목록 · `trash/` 삭제한 글
- `logs/batch-<날짜>.log`, `cron.log`, `admin.log`

## [완료]가 하는 일
활성 글만 `content/insights/` 에 쓰고 → `validate-content` → `build-dist` → `content/insights`·`dist/` 만 커밋(트레일러 `AI-Insights-Publish: 1`) → `git push origin main` → OCI-2가 2분 안에 반영.
다음 경우에는 저장만 하고 push하지 않는다(화면에 이유 표시):
- main이 아닌 브랜치
- 이 관리자가 만들지 않은, 아직 push되지 않은 커밋이 있을 때(검수 대기 기능이 섞여 배포되지 않도록)
- `public/`·`content/`·`scripts/` 에 커밋되지 않은 변경이 있을 때(dist/ 에 섞이지 않도록)

## 소스와 후보 (server/ai/sources.json)
- 종류: `feed`(RSS/Atom) · `page-links`(목록 페이지 링크를 어제와 비교) · `dated-sections`(릴리스 노트의 날짜 소제목) · `github-repos`(조직의 새 저장소) · `github-search`(최근 2주 새 저장소, 별 50개 이상) · `github-trending` · `readme-links`(awesome 목록 README). 항목에 날짜가 없는 피드는 `diff: true`로 어제와 비교.
- 어제와 비교하는 소스는 **첫 실행에 기준선만 기록**한다(날짜가 있는 릴리스 노트는 7일 안의 것만 새 항목). 기준선은 `snapshots/<소스 id>.json`.
- 같은 `bundle`(claude·codex·gemini)의 릴리스 항목 2건 이상은 "신기능 정리" 후보 하나로 묶는다. 요약 단계(Claude)가 후보마다 글 유형(guide·features·compare·insight)을 정하고, 같은 쓰임새 도구 2~4개를 "비교" 후보로 묶을 수 있다. 후보 풀은 상위 5+3개, 알림에는 5개.
- 403·429는 로그만 남기고 다시 시도하지 않는다. GitHub API는 비로그인(시간당 60회, 검색 분당 10회) — 하루 1회 배치는 7회 안팎을 쓴다.
- 배치 로그에 후보마다 `c1 [features] 제목 <- 출처들` 줄이 남는다.

## 글 유형
팝업에서 후보마다 유형 태그를 보고 드롭다운으로 바꿀 수 있다. [완료] 때 고른 유형의 형식(`scripts/lib/insight-schema.mjs` TYPE_FORMATS, 라벨·순서는 `content/catalog.json` ai.types)으로 만든다. 설치 명령·프롬프트는 원문에 글자 그대로 있는 것만 남기고 나머지는 지운다. 인사이트가 아닌 글은 ✎ 수정에서 유형별 섹션을 JSON으로 고친다.

## 생성 엔진
`claude -p --model claude-sonnet-5-5 --safe-mode --tools "" --strict-mcp-config --no-session-persistence --output-format json --json-schema …`
도구 없이 원문을 자료로만 넘긴다. 테스트는 `AI_GENERATOR=fake`, `AI_PUBLISH=files`, `AI_FETCH=off`.

## 수동 실행
```
npm run ai:batch                                   # 배치 한 번
HOST=100.111.173.69 PORT=8792 npm run admin        # 관리자 서버
npm run check:links                                # 공개 글의 출처 링크 검사
```

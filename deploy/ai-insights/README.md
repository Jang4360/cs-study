# AI 인사이트 — OCI-1 실행 (docs/intent/ai-insights.md)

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

## 생성 엔진
`claude -p --model claude-sonnet-5-5 --safe-mode --tools "" --strict-mcp-config --no-session-persistence --output-format json --json-schema …`
도구 없이 원문을 자료로만 넘긴다. 테스트는 `AI_GENERATOR=fake`, `AI_PUBLISH=files`, `AI_FETCH=off`.

## 수동 실행
```
npm run ai:batch                                   # 배치 한 번
HOST=100.111.173.69 PORT=8792 npm run admin        # 관리자 서버
npm run check:links                                # 공개 글의 출처 링크 검사
```

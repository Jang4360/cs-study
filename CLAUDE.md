1. 콘텐츠: content/(웹에 그대로 공개되는 완성본: catalog.json · incidents/ · topics/ · insights/=활성 AI 글만) · 사건 초안·문제지·교차검증 기록은 docs/incidents-wip/<사건 id>/(비공개)
2. 문서: docs/decisions.md(확정 결정 — 먼저 읽기) · docs/spec/SPEC.md(구현 명세, 퀘스트는 experience-format.md) · docs/research/(CASES.md 사례 조사, design/ 레퍼런스) · docs/playbooks/(반복 절차) · docs/intent/(인터뷰 결과)
3. 코드: public/(화면, js/exp/ 설명형 차트·시퀀스, styles/app.css 라이트·다크 단일 테마) · server/server.mjs(정적 서버) · AI 인사이트: server/admin.mjs + admin/(관리자, OCI-1 전용) · server/ai/(수집·생성·공개) · scripts/ai-batch.mjs(매일 배치) · tests/acceptance/(수용 테스트) · scripts/validate-content.mjs(+ lib/experience-schema.mjs) · deploy/(OCI-2 배포)
4. 실행: 미리보기 http://100.111.173.69:8790 (OCI-1, 저장소를 실시간 서빙) · 배포: `npm run build`로 dist/ 갱신·커밋 → main push → OCI-2가 2분 안에 받아 dist/ 서비스(deploy/README.md) · 테스트 `npm test` · AI 배치·관리자는 deploy/ai-insights/README.md(cron, 비공개 데이터는 저장소 밖)
5. 작업 방식: 전역 규칙(인터뷰 → intent → Claude 구현·테스트 → NEON 읽기 전용 검수) · 새 사건은 docs/spec/experience-format.md 절차(초안 → 형식 검사 → 수치 정합성 검토) 후 content/ 반영

# cs-study — 사건 기반 CS 학습 웹앱 (인시던트 랩, 가칭)

## 이 저장소에서만 지킬 것
- 정답·초안을 `content/`에 두지 않는다. `content/`는 정적 서버가 그대로 공개한다.
- 사건의 가상 로그·수치는 서로 맞아야 한다(RSS = 힙 + 힙 밖, 타임스탬프 순서, 상태 코드 의미 등). 바꾸면 교차검증을 다시 돌린다.
- 사건·주제 텍스트는 JSON에만 둔다. JS에 하드코딩하지 않는다. 바꾼 뒤 `npm run validate`.
- 서버는 `HOST`·`PORT`로만 바인딩한다(기본 127.0.0.1). `0.0.0.0` 금지. 런타임 외부 요청(CDN·웹폰트) 금지, 런타임 의존성 0.
- e2e는 `.cjs`로 쓰고 `timeout 600 npx playwright test -c tests/acceptance/playwright.config.cjs --reporter=line`로 돌린다. Node 24에서 Playwright 1.49.1 러너는 ESM 설정에서 말없이 멈춘다.
- 확정되지 않은 것(제품명, 역량 산식, 참고 사례 노출 등)은 docs/decisions.md 의 '미정'을 보고, 정하지 말고 묻는다.

## 질문할지 바로 할지
- 오타 수정, 단순 조회, 지시가 명확한 작업은 질문 없이 바로 수행한다.
- 요청에 상위 목표(Why), 대상(Who), 완료 기준(Success), 제약 조건(Constraint) 중 하나라도 빠져 있어서 방향이 달라질 수 있다면, 계획·코드 작성 전에 반드시 `interview-me` 스킬을 먼저 실행한다.
- 인터뷰로 의도가 확정되면 목표(Why)와 하지 않을 것(Out of scope)을 `docs/intent/<주제>.md`로 저장하고, 새 세션에서 깔끔하게 구현할 수 있도록 그 자리에서 턴을 멈춘다.

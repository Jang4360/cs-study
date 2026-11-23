# cs-study — 인시던트 랩 (가칭)

실제 장애 사례를 바탕으로 만든 가상 사건에서 지표를 읽고, 해결안 여러 개를 두 상황에서 직접 돌려 보며 트레이드오프를 체감하는 퀘스트 모드와, 개념을 빠르게 익히는 일반 학습 모드로 된 개인용 CS 학습 웹앱.

```bash
npm install                       # devDependency(@playwright/test)만 설치
HOST=127.0.0.1 PORT=8790 npm start
npm test                          # 콘텐츠 검사 → 단위 → e2e
```

지도와 작업 규칙은 CLAUDE.md, 확정 결정은 docs/decisions.md, 구현 명세는 docs/spec/SPEC.md, 퀘스트 형식은 docs/spec/experience-format.md.

# 사건 작업 공간 (비공개)

사건 초안, 블라인드 교차검증용 문제지, 검수 기록을 사건별 폴더에 둔다. 웹에 공개되지 않는다(정적 서버는 `content/`와 `public/`만 서빙).

- `<사건 id>/problem.md` — 정답 없이 문제만 담은 파일(검증 당시 버전)
- `<사건 id>/ask.md` — NEON에 준 지시
- `<사건 id>/neon-blind-review.txt` — NEON 답과 기술 리뷰 원문
- 그 밖의 재현 스크립트 등

주의: inc-001, inc-003의 problem.md는 **수정 전** 증거 기준이다. 리뷰 지적을 반영해 고친 최종본은 `content/incidents/<id>.json`이고, 반영 내역은 그 파일의 `verification`에 있다.

## 2026-11-23 체험형 개편 이후
- inc-001, inc-003 은 퀘스트에서 내렸다(content/ 에서 삭제). 이 폴더의 problem.md·검수 기록은 새 틀로 옮길 때 소재로 보관한다. 위 문단의 "최종본 content/incidents/<id>.json" 은 커밋 0c68189 시점의 git 기록에서 볼 수 있다.
- `inc-003/experience.json` — inc-003을 `experience-v1` 형식으로 옮겨 적은 **지면 검증본**(Success c). 형식(검사기)을 바꾸지 않고 통과한다: `node scripts/validate-content.mjs --experience docs/incidents-wip/inc-003/experience.json`. 지표 수치는 problem.md 의 memstat 기준(RSS = 힙 + 다이렉트 + 370MB)이고, 01번 서버 계열과 결과 차트·통계는 지면 검증용으로 새로 만든 근사치라 **공개 전 수치 교차 검토가 필요하다.** content/ 에 넣지 않는다.

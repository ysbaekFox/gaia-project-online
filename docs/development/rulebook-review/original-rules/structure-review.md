# 규칙 문서 구조 점검 및 재구성 제안

## 1) 중복된 규칙 목록

- `game-structure.md` vs `setup.md`
  - 중복 내용: 셋업 항목(무작위 구성 요소, 확장 셋업 항목)
  - 문제: 물리 규칙 설명과 엔진 입력 규칙이 섞여 읽는 순서에 따라 해석이 달라질 수 있음
- `turn-structure.md` vs `power-system.md`
  - 중복 내용: 수동 충전 처리 순서, 파워 처리 타이밍
  - 문제: 단계 순서(언제 처리)와 계산 규칙(어떻게 계산)이 분리되지 않으면 구현 포인트 탐색이 어려움
- `actions/research.md` vs `tech-tiles.md`
  - 중복 내용: 기술 타일 획득 시 연구 전진, 2->3 파워 충전 트리거
  - 문제: 연구 행동 규칙과 타일 규칙의 경계가 흐려 단일 기준 판단이 어려움
- `tech-tiles.md` vs `lost-fleet/index.md`
  - 중복 내용: 잃어버린 함대 추가 고급 기술 타일 획득 조건
  - 문제: 두 문서의 서술이 엇갈리면 legality 구현이 분기됨
- `actions/main-actions.md` vs `actions/*`
  - 중복 내용: 메인 행동별 상세 서술과 각 행동 파일의 진입점 서술
  - 문제: 허브 문서가 상세 규칙을 품고 있어 문서 소유 경계가 불명확함

## 2) 구조적으로 개선이 필요한 문서 목록

- `turn-structure.md`
  - 이유: 단계 순서가 종족 문서와 충돌하기 쉬운 핵심 축이라 표현 일관성 강화 필요
- `setup.md`
  - 이유: 확장 셋업 변수의 명명/필드 정의를 더 명시해야 replay 재현성에 유리
- `tech-tiles.md`, `lost-fleet/index.md`
  - 이유: 확장 고급 기술 조건의 단일 기준을 공통 문장으로 통일 필요
- `factions/itars.md`
  - 이유: 가이아 단계 순서가 공통 턴 구조와 충돌 가능

## 3) 추천 문서 구조(재구성 제안)

- 원칙: "허브는 링크 중심, 상세는 단일 기준"
- 권장 계층:
  - 상위 허브: `index.md`
  - 게임 흐름/타이밍: `turn-structure.md`
  - 셋업/결정성: `setup.md`
  - 자원/파워 계산: `resources.md`, `power-system.md`
  - 행동별 legality/state transition: `actions/*.md`
  - 점수 체계: `scoring.md` + `round-missions.md` + `final-missions.md`
  - 확장 규칙: `lost-fleet/index.md`
  - 종족 예외: `factions/index.md` + 개별 종족 문서
- 정리 가이드:
  - `main-actions.md`는 행동 목록/링크/공통 진입 규칙만 유지
  - 각 행동의 조건/비용/효과는 대응 `actions/<action>.md`로 점진 이관
  - 중복 서술은 "단일 기준" 문구로만 유지

## 4) 각 문서 수정 제안 (이동/삭제/병합)

- `main-actions.md`
  - 제안: 장기적으로 상세 규칙 본문을 각 행동 파일로 분리
  - 이유: 행동별 테스트 케이스와 1:1 매핑이 쉬워짐
- `setup.md`
  - 제안: 확장 조건 선택 필드명(예: `lostFleetAdvancedTechConditionRule`)을 payload 예시로 명시
  - 이유: 초기화 검증 코드와 문서 매핑이 단순해짐
- `turn-structure.md` + `factions/itars.md`
  - 제안: 가이아 단계 순서를 공통 문서 기준으로 고정하고 종족 문서는 참조만 유지
  - 이유: 종족 예외가 공통 단계 정의를 뒤집지 않도록 방지
- `tech-tiles.md` + `lost-fleet/index.md`
  - 제안: 추가 고급 기술 타일 조건(A/B) 설명을 동일 템플릿으로 통일
  - 이유: 확장 legality 판정 로직의 단일 기준 확보

## 5) 실제 수정 반영 내용

- `actions/main-actions.md`
  - 상세 규칙 본문을 제거하고, 공통 진입 규칙 + 행동 인덱스 허브로 경량화
- `actions/build-mine.md`, `actions/start-gaia-project.md`, `actions/upgrade-structure.md`, `actions/special-actions.md`, `actions/dispatch-shuttle.md`, `actions/pass.md`
  - 각 행동 문서에 조건/비용/효과 본문을 이관해 문서 소유 범위를 명확화
- `turn-structure.md`
  - 가이아 단계 순서를 "변환 -> 귀환 -> 종족 특수효과"로 정리
- `factions/itars.md`
  - 아이타 가이아 단계 처리 순서를 공통 규칙과 동일하게 정렬
- `tech-tiles.md`
  - 잃어버린 함대 추가 고급 기술 조건을 A/B 중 셋업 시 단일 선택으로 정리
- `lost-fleet/index.md`
  - 추가 고급 기술 조건 설명을 `tech-tiles.md`와 동일 기준으로 통일
- `game-structure.md`
  - 셋업 항목의 추가 고급 기술 조건을 A/B 선택 고정 방식으로 수정
- `setup.md`
  - `INITIALIZE_GAME` 필수 항목에서 추가 고급 기술 조건을 `A|B` 선택 결과로 명시

## 비고

- 이번 수정은 규칙 의미를 바꾸기보다, 이미 합의된 해석을 문서 간 충돌 없이 맞추는 데 초점을 두었다.
- `actions/main-actions.md` 허브 경량화와 행동별 상세 이관은 반영 완료 상태다.
- 남은 후속 과제는 `setup.md` payload 예시 명시 강화(필드명 예시 추가) 정도다.
- `setup.md`에 `INITIALIZE_GAME` payload 예시(TypeScript 인터페이스) 추가 완료.

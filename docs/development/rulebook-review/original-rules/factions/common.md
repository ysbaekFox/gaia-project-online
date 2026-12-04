# 종족 공통 구조

## 목표

팩션 공통 모델, 상태 요소, 액션 인터페이스, 예외 처리 원칙을 한곳에 정리한다.

## 공통 문서 구조

- 상세 팩션 문서는 동일 템플릿(개요/시작 조건/종족 보드 정보/고유 능력/액션/자원 및 비용/점수/상호작용/구현 메모)을 따른다.
- 종족 보드 공통 수입 기준은 `board-income-reference.md`를 사용한다.
- 엔진 구현에서는 공통 규칙 + faction hook 오버라이드 방식으로 해석한다.

## 상태 요소

- `faction.id`: 종족 ID
- `faction.homePlanet`: 모행성/시작 행성
- `faction.startingResources`: 시작 자원
- `faction.startingPower`: 시작 파워
- `faction.researchLevels`: 시작 연구 트랙 레벨
- `faction.abilities`: 종족 능력 목록
- `player.faction`: 플레이어가 선택한 종족

## 관련 액션

- `SELECT_FACTION`: 종족 선택
- `USE_FACTION_ABILITY`: 종족 능력 사용
- 종족 능력이 액션 payload에 추가 필드를 요구하는 경우 `../payloads.md`를 단일 기준으로 참조한다.

## 예외 규칙 처리 원칙

- 종족 예외의 단일 기준은 각 개별 팩션 문서다.
- 공통 문서(`actions/*`, `power-system.md` 등)에는 링크만 두고 상세 예외는 중복 작성하지 않는다.
- 엔진 구현에서는 faction registry + hook 구조를 우선 사용한다.

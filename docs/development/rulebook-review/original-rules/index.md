# 규칙 문서 인덱스 (Rule Index)

## 목표

엔진 구현자가 규칙의 단일 문서 위치를 빠르게 찾을 수 있도록 문서 구조와 소유 범위를 정리한다.

## 문서 사용 원칙

- 허브 문서(`index.md`, `actions/main-actions.md`, `factions/index.md`)는 링크와 탐색 가이드를 제공한다.
- 실제 규칙 해석(조건/비용/효과/타이밍)은 각 상세 문서를 단일 기준으로 사용한다.
- 문서 간 서술이 겹칠 때는 상세 문서의 "단일 기준" 참조를 우선한다.

## 문서 소유 범위

- `game-structure.md`: 게임 준비, 6라운드 구조, 시작 배치 순서
- `setup.md`: 셋업 확정 입력과 엔진 결정성 해석(`INITIALIZE_GAME` 기준)
- `payloads.md`: 핵심 액션 payload 필드 단일 기준
- `turn-structure.md`: 라운드 단계 진행 순서(수입/가이아/행동/정리)
- `round-boosters.md`: 라운드 부스터 10종의 수입·특수 행동·패스 점수
- `geometry.md`: 육각 좌표계와 공통 거리 계산 공식
- `map.md`: 맵 구성, 좌표계, 섹터/인터페이스/깊은 우주 배치
- `planets.md`: 행성 타입, 테라포밍 관계, 행성별 예외
- `resources.md`: 자원 종류, 프리 액션 변환
- `power-system.md`: 파워 충전/사용/수동 충전의 정밀 규칙
- `actions/main-actions.md`: 메인 행동 허브(공통 진입 규칙 + 행동 인덱스)
- `actions/build-mine.md`: 광산 건설 행동 진입점
- `actions/start-gaia-project.md`: 가이아 프로젝트 시작 행동 진입점
- `actions/upgrade-structure.md`: 건물 업그레이드 행동 진입점
- `actions/federation.md`: 연방 형성 규칙(연결, 위성, 토큰)
- `action-catalog.md`: UI·저장·RL에서 공통으로 쓰는 행동 ID
- `federation-tokens.md`: 연방 토큰 ID/효과/면 상태/재발동/상태 모델
- `actions/research.md`: 연구 트랙 전진 규칙과 트랙별 효과
- `actions/special-actions.md`: 특수 행동 규칙 진입점
- `actions/dispatch-shuttle.md`: 탐사 셔틀 배치 규칙 진입점
- `actions/pass.md`: 패스 규칙 진입점
- `tech-tiles.md`: 기본/고급 기술 타일 규칙
- `round-missions.md`: 라운드 미션 점수 트리거
- `scoring.md`: 점수 체계 개요와 합산 규칙
- `final-missions.md`: 최종 미션 상세 규칙
- `factions/index.md`: 종족 규칙 허브(18개 팩션 링크)
- `factions/common.md`: 종족 공통 구조/상태 요소/예외 처리 원칙
- `factions/board-income-reference.md`: 종족 보드 수입 공통 기준과 예외 매트릭스
- `factions/*.md`: 개별 팩션 상세 규칙(18개)
- `lost-fleet/index.md`: 잃어버린 함대 확장 규칙

## 탐색 가이드 (엔진 구현 관점)

### 엔진 구현 빠른 시작

1. `setup.md`: 초기화 payload와 검증 정책을 먼저 확정
2. `payloads.md`: 액션 payload 필수 필드 확인
3. `turn-structure.md`: 단계 순서/타이밍/동시 처리 규칙 확인
4. `actions/main-actions.md`: 행동 인덱스 확인 후 해당 `actions/*.md` 상세 규칙 확인
5. `factions/index.md`: 종족 override와 예외 규칙 확인

- 턴 순서/타이밍 이슈: `turn-structure.md` → 관련 액션 문서
- legality 이슈: `actions/*.md` + `power-system.md` + `planets.md`
- 셋업/결정성 이슈: `setup.md`
- 연방 토큰 이슈: `federation-tokens.md`
- 점수 트리거 이슈: `round-missions.md` + `final-missions.md` + `scoring.md`
- 종족 예외 이슈: `factions/index.md` 및 종족별 상세 문서
- 확장 규칙 이슈: `lost-fleet/index.md` + 연결된 본판 규칙 문서

## 구현 코드 연결

- `gaia_project/models.py`: 공통 상태와 action/event 모델
- `gaia_project/geometry.py`: 좌표, 거리, 회전 구현
- `gaia_project/map_data.py`: 문서의 맵 타일/슬롯 데이터
- `gaia_project/map_generator.py`: 물리 게임의 무작위 맵 셋업 생성과 검증
- `gaia_project/map_renderer.py`: 맵 시각화
- `gaia_project/setup.py`: `INITIALIZE_GAME` 확정 입력 검증 골격
- `gaia_project/engine.py`: 결정적 상태 전이와 action handler 확장 지점
- `gaia_project/game_window.py`: action 후 갱신되는 맵/플레이어 상태 창
- `gaia_project/simulator.py`: 터미널 대화형 시뮬레이션 진입점

엔진 코어는 무작위 추첨을 수행하지 않는다. `MapGenerator`는 물리 게임의 무작위 준비 절차를 위한 별도 도구이며, 생성 결과를 확정 `MapState`로 만든 뒤 엔진에 전달한다.

현재 구현 범위와 단순화된 규칙은 `../implementation-status.md`에서 확인한다.

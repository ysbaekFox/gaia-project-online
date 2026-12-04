# 셋업과 결정성 (Setup and Determinism)

## 목표

물리 게임의 무작위 셋업 절차를 엔진에서 재현 가능한 확정 입력으로 다루기 위한 단일 기준을 정의한다.

## 규칙 설명

### 물리 게임 셋업(무작위 절차)

- 물리 게임에서는 맵 타일, 기술 타일, 점수 타일, 라운드 부스터, 종족, 턴 순서 등을 무작위로 준비한다.
- 확장 사용 시(잃어버린 함대)에도 추가 고급 기술 조건, 우주선 특수 연방 토큰, 경제 오버레이 면 등 무작위 요소가 존재한다.

### 엔진 결정성 규칙

- 엔진의 `INITIALIZE_GAME`는 무작위 추첨을 수행하지 않는다.
- 엔진은 이미 확정된 셋업 결과 payload를 입력으로 받아 그대로 state에 고정한다.
- 엔진의 `INITIALIZE_GAME` payload에는 `map_setup`이 항상 포함되어야 한다.
- 다른 문서의 "무작위" 표현은 물리 게임 절차 설명이며, 엔진 구현에서는 사전에 확정된 입력 값으로 해석한다.

### `INITIALIZE_GAME` payload 예시

```typescript
interface InitializeGamePayload {
  // 맵 타일 배치: 각 섹터/인터페이스/깊은 우주구역 타일 ID와 좌표/회전/면 상태
  map: {
    mainSectorTiles: Array<{ tileId: string; q: number; r: number; rotation: number; faceUp: boolean }>;
    interfaceTiles: Array<{ tileId: string; q: number; r: number; rotation: number; faceUp: boolean }>;
    deepSpaceTiles: Array<{ tileId: string; q: number; r: number; rotation: number; faceUp: boolean }>;
  };

  // 기술 타일 배치
  researchBoard: {
    basicTiles: Array<{ slotId: string; tileId: string }>; // 9개 슬롯
    advancedTiles: Array<{ slotId: string; tileId: string }>; // 6개 슬롯
    federationTokenAtLvl5: { tileId: string }; // 테라포밍 5레벨 보너스
  };

  // 점수 타일
  scoring: {
    roundScoreTiles: string[]; // 6장 순서
    finalScoreTiles: string[]; // 2장 선택
  };

  // 라운드 부스터 (4인: 7개)
  roundBoosters: string[];

  // 플레이어
  players: Array<{ playerId: string; factionId: string; turnOrder: number }>;

  // 잃어버린 함대 확장 (사용 시)
  lostFleet?: {
    advancedTechCondition: 'A' | 'B'; // A: 승점 25+, B: 셔틀 3개 이상
    specialFederationTokens: string[]; // 8종 중 4개 선택
    spaceshipTokenPlacement: Record<string, string>; // shipId -> tokenId
    economyOverlay: { lvl3: 'front' | 'back'; lvl4: 'front' | 'back' };
    fleetBasicTiles: { rebels: string; tfMars: string; eclipse: string };
    artifacts: {
      selected: string[]; // 13종 중 4개
      slots: Record<string, string>; // artifactSlot1..4 -> artifactId
    };
  };

  // 팅커로이드 사용 시
  tinkererAltHomeColors?: Record<string, string>; // factionId -> color
}
```

### `INITIALIZE_GAME` 셋업 payload 필수 항목

- 메인 섹터/인터페이스/깊은 우주구역 타일 배치 결과(타일 ID, 위치, 회전, 앞/뒷면)
- 기본 기술 타일 9칸 배치 결과
- 고급 기술 타일 6슬롯 배치 결과
- 테라포밍 트랙 5레벨 보너스 연방 토큰 배치 결과
- 라운드 점수 타일 6장 순서
- 최종 점수 타일 2장 선택 결과
- 라운드 부스터 공개 목록(4인 고정: 7개)
- 플레이어별 종족 선택 결과(중복 불가)
- 초기 턴 순서
- 잃어버린 함대 사용 시: 추가 고급 기술 조건 선택 결과(`A` 또는 `B`) 고정 적용
- 잃어버린 함대 사용 시: 특수 연방 토큰 8종 중 선택된 4개 ID와 우주선 4개 배치 결과
- 잃어버린 함대 사용 시: 경제 트랙 오버레이(Lv3/Lv4) 앞/뒷면 선택 결과
- 잃어버린 함대 사용 시: LF 추가 기본 기술 타일 3종의 우주선별 배치 결과(`rebels/tfMars/eclipse` -> `tileId`)
- 잃어버린 함대 사용 시: 트와일라잇 인공물 13종 중 선택된 4개 ID
- 잃어버린 함대 사용 시: 트와일라잇 인공물 슬롯 배치 결과(`artifactSlot1..4` -> `artifactId`)
- 팅커로이드 사용 시: 모행성 없는 상대 종족의 대체 모행성 색상 지정 결과

### 연구 보드 슬롯 ID 기준

- `research_board.basic_tiles`의 `slot_id`는 아래 9개를 정확히 한 번씩 사용한다.
  - `BASIC_TERRAFORMING`
  - `BASIC_NAVIGATION`
  - `BASIC_ARTIFICIAL_INTELLIGENCE`
  - `BASIC_GAIA_PROJECT`
  - `BASIC_ECONOMY`
  - `BASIC_SCIENCE`
  - `BASIC_FREE_1`
  - `BASIC_FREE_2`
  - `BASIC_FREE_3`
- `research_board.advanced_tiles`의 `slot_id`는 아래 6개를 정확히 한 번씩 사용한다.
  - `ADV_TERRAFORMING`
  - `ADV_NAVIGATION`
  - `ADV_ARTIFICIAL_INTELLIGENCE`
  - `ADV_GAIA_PROJECT`
  - `ADV_ECONOMY`
  - `ADV_SCIENCE`

### `INITIALIZE_GAME` 검증 정책

- 엔진은 셋업 payload를 엄격 검증한다.
- 셋업 제약(맵 배치 제약, 타일 배치 제약, 확장 제약 포함)을 위반한 payload는 거부한다.
- 기본 기술 타일 9칸 배치는 9종 고유 타일의 순열이어야 하며, 중복 ID가 있으면 거부한다.
- 메인 섹터 타일 배치를 제공하면 `M01..M10` 전체를 중복 없이 포함해야 하며, 회전은 `0/60/120/180/240/300` 중 하나여야 한다.
- 메인 섹터 타일 좌표는 `map.md`의 메인 섹터 슬롯 중심 좌표 10개와 정확히 일치해야 한다.
- 인터페이스 타일 배치를 제공하면 `map.md`의 표준 인터페이스 타일 ID 10개를 중복 없이 포함해야 하며, 회전은 0도여야 한다.
- 인터페이스 타일 좌표는 `map.md`의 고정 인터페이스 좌표 10개와 정확히 일치해야 한다.
- 인터페이스 타일의 함대 타일 4개(`IF-SHIP-*`)는 서로 육각 거리 4 이상이어야 한다.
- 깊은 우주 타일 배치를 제공하면 정확히 8개여야 하고 `DS1..DS8`을 각각 1개씩 포함해야 하며, 회전은 `0/120/240` 중 하나여야 한다. 각 `DS` 타일은 A/B 중 한 면만 선택하므로 같은 타일의 양면을 동시에 배치할 수 없다.
- 깊은 우주 타일 좌표는 `map.md`의 깊은 우주구역 슬롯 좌표 중 "좌표 1(앵커 좌표)" 8개와 정확히 일치해야 한다.
- 잃어버린 함대 사용 시 LF 추가 기본 기술 타일 배치는 3종을 `rebels/tfMars/eclipse`에 1개씩 중복 없이 배치해야 하며, 누락/중복은 거부한다.
- 잃어버린 함대 사용 시 트와일라잇 인공물은 13종 중 4개를 중복 없이 선택해야 하며, 누락/중복은 거부한다.
- 잃어버린 함대 사용 시 트와일라잇 인공물 슬롯 배치는 4개 슬롯이 모두 채워져야 하며, 슬롯 간 중복 ID는 거부한다.
- 팅커로이드 사용 시 모행성 없는 상대 종족이 있다면, 각 종족의 대체 모행성 색상 지정이 payload에 존재해야 하며 누락/중복 지정은 거부한다.
- 위 대체 모행성 색상은 7개 기본 행성색 집합에서만 허용하며, 대체 지정끼리의 중복 색상은 거부한다.
- 실제 참가 종족의 모행성 색상과 대체 지정 색상이 같아지는 것은 허용한다.
- 엔진은 잘못된 payload를 자동 보정하지 않는다.
- 엔진은 내부 일관성뿐 아니라 규칙 제약 충족 여부까지 검증해야 한다.

### 종족 ID 기준

- `factions`는 `factions/*.md`에 정의된 종족 ID만 허용한다.
- 현재 엔진 허용 ID: `terrans`, `itars`, `xenos`, `lantida`, `gleens`, `bal-taks`, `tinkerer`, `nebula`, `taklons`, `moweyds`, `space-giant`, `dakanian`, `mad-android`, `firaks`, `embas`, `geodens`, `hadsch-hallas`, `hive`.

## 상태 요소

- `setup.map`: 맵 셋업 확정 결과
- `setup.researchBoard`: 연구 보드 타일 배치 확정 결과
- `setup.scoring`: 라운드/최종 점수 타일 확정 결과
- `setup.roundBoosters`: 공개 라운드 부스터 목록
- `setup.players`: 종족/초기 순서 확정 결과
- `setup.lostFleet`: 잃어버린 함대 셋업 확정 결과

## 관련 액션

- `INITIALIZE_GAME`: 게임 전체 초기화
- `INITIALIZE_MAP`: 맵 초기화(셋업 payload 기반)

## 예외 규칙

- 없음. 엔진은 셋업 무작위를 생성하지 않고, 입력된 확정 결과만 사용한다.

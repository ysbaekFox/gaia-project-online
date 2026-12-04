# 액션 payload 스키마

## 목표

결정적 replay와 legality 검증을 위해 핵심 액션 payload 필드를 단일 기준으로 정리한다.

## 공통 원칙

- 모든 action은 `actionType`, `playerId`를 포함한다.
- 플레이어 선택이 결과에 영향을 주는 경우, 선택 정보는 payload에 명시한다.
- 엔진은 payload를 자동 보정하지 않는다.

## `PROCESS_INCOME`

- `powerPartsOrder[]`: 파워 관련 수입 파트 적용 순서 배열
- 비파워 수입 파트 순서는 payload로 받지 않고 엔진 고정 순서를 사용한다.

## `INITIALIZE_GAME`

- `factions`: 4인 종족 ID 튜플(필수)
- `factions`는 `setup.md`의 종족 ID 기준 집합만 허용한다.
- `map_setup`: 셋업 확정 입력(필수)
- `research_board`, `scoring`, `round_boosters`, `players`: 셋업 확정 입력(선택)
- `map_setup.main_sector_tiles`를 제공하면 `M01..M10` 전체를 중복 없이 포함해야 한다.
- `map_setup.main_sector_tiles`의 좌표는 `map.md`의 메인 섹터 슬롯 중심 좌표 10개와 정확히 일치해야 한다.
- `map_setup.interface_tiles`를 제공하면 `map.md`의 표준 인터페이스 타일 ID 10개를 중복 없이 포함해야 한다.
- `map_setup.interface_tiles`의 좌표는 `map.md`의 고정 인터페이스 좌표 10개와 정확히 일치해야 한다.
- `map_setup.interface_tiles`에서 함대 타일 4개(`IF-SHIP-*`)는 서로 육각 거리 4 이상이어야 한다.
- `map_setup.deep_space_tiles`를 제공하면 8개를 포함해야 하며, 각 ID는 `DS1A..DS8B` 범위에서 `DS1..DS8`을 한 번씩 포함해야 한다.
- `map_setup.deep_space_tiles`의 좌표는 `map.md` 깊은 우주구역 슬롯의 "좌표 1(앵커)" 8개와 정확히 일치해야 한다.
- 회전 제약: 메인 타일은 `0/60/120/180/240/300`, 인터페이스 타일은 `0`, 깊은 우주 타일은 `0/120/240`만 허용.
- `research_board.basic_tiles.slot_id`는 `setup.md`의 9개 기본 슬롯 ID 집합을 정확히 한 번씩 사용해야 한다.
- `research_board.advanced_tiles.slot_id`는 `setup.md`의 6개 고급 슬롯 ID 집합을 정확히 한 번씩 사용해야 한다.
- `scoring.round_score_tiles`는 `round-missions.md`의 라운드 미션 ID(`RM-*`)만 사용할 수 있다.
- `scoring.final_score_tiles`는 `final-missions.md`의 최종 미션 ID(`FM-*`)만 사용할 수 있다.
- `lost_fleet`: 잃어버린 함대 확장 셋업 입력(선택)
- `tinkerer_alt_home_colors`: 팅커로이드 대체 모행성 색상 매핑(선택)
- `lost_fleet`를 제공하는 경우, `special_federation_tokens`/`spaceship_token_placement`/`fleet_basic_tiles`/`artifacts`를 함께 제공해야 한다.
- `lost_fleet.special_federation_tokens`는 `federation-tokens.md`의 특수 연방 토큰 ID 8종 중 4개를 사용한다.
- `lost_fleet.fleet_basic_tiles`는 `LF-ORE1-KN3`/`LF-TF2-FREE-MINE`/`LF-NAV+1`의 순열이어야 한다.
- `lost_fleet.artifacts.selected`는 `lost-fleet/index.md`의 인공물 ID 13종 중 4개를 사용한다.
- 상세 필드와 검증 기준은 `setup.md`를 단일 기준으로 사용한다.

## `PASSIVE_CHARGE`

- `triggerActionId`: 충전 창을 연 트리거 action ID
- `chargeAmount`: 실제 충전량 (`0` 허용)
- `vpPaid`: 지불한 승점
- 거절/0 충전도 반드시 action으로 기록한다.

## `FORM_FEDERATION`

- `buildings[]`: 연방에 포함할 건물 ID/좌표
- `satellites[]`: 위성 좌표 목록 (`q`, `r`)
- `hive_satellites[]`: 하이브 PI로 미리 배치한 전용 위성 중 이번 연방에 편입할 좌표 목록
- `tokenId`: 획득할 연방 토큰 ID
- `shipId`: `tokenId`가 `SFT-*`일 때 필수(해당 우주선 슬롯 특수 토큰 출처)

## `ACQUIRE_TECH_TILE`

- `tileType`: `BASIC` | `ADVANCED` | `FLEET_BASIC`
- `tileId`: 획득할 기술 타일 ID
- `source`: 획득 출처
- `targetTrackId`: 연동 연구 트랙 ID
- `coverBasicTileId`: 고급 기술 타일 획득 시 덮을 기본 기술 타일 ID

## `DISPATCH_SHUTTLE`

- `shipId`: 대상 우주선 ID
- `slotId`: 대상 우주선 슬롯 ID
- `payment`: 셔틀 배치 비용 지불 정보

## `USE_SPACESHIP_ACTION`

- `shipId`: 우주선 ID
- `slotId`: 우주선 행동 슬롯 ID
- `payment`: 행동 비용 지불 정보
- `target`: 행동 타깃(필요 시)

## `ACQUIRE_ARTIFACT`

- `shipId`: `TWILIGHT`
- `artifactSlotId`: 획득할 인공물 슬롯 ID
- `payment.removedPowerTokenCount`: 제거할 파워 토큰 개수(고정 6)
- 제거 기준은 파워 가치가 아닌 토큰 개수 기준이다.

## `USE_POWER` 및 파워 비용 포함 액션

- `payment.powerTokens[]`: 지불 토큰 조합
- `payment.powerTokens[].sourceZone`
- `payment.powerTokens[].tokenType` (`NORMAL`, `BRAIN_STONE`)
- `payment.powerTokens[].count`

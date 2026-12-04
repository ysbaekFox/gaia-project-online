# 연방 토큰 (Federation Tokens)

## 목표

연방 토큰의 종류, 수량, 면 상태, 소모/재발동 규칙, 상태 모델을 단일 문서로 정의한다.

## 규칙 설명

### 토큰 분류와 공급량

- **기본 연방 토큰**: 6종류, 종류별 3개
- **특수 연방 토큰**: 8종류, 종류별 1개
- 기본 연방 토큰은 공급이 소진되면 해당 종류를 더 이상 획득할 수 없다.

### 기본(기술) 연방 토큰 6종

| ID | 효과 | 면 상태 |
|----|------|--------|
| `BFT-07-ORE2` | 7점 + 2광석 | 앞면: 녹색 / 뒷면: 회색 |
| `BFT-07-CRED6` | 7점 + 6크레딧 | 앞면: 녹색 / 뒷면: 회색 |
| `BFT-08-QIC1` | 8점 + 1정보큐브(QIC) | 앞면: 녹색 / 뒷면: 회색 |
| `BFT-08-PWR2-Z1` | 8점 + 파워 토큰 2개 생성(파워 구역 I) | 앞면: 녹색 / 뒷면: 회색 |
| `BFT-12-GRAY` | 12점 | 앞면: 회색 / 뒷면: 회색 |
| `BFT-06-KNOW2` | 6점 + 2지식 | 앞면: 녹색 / 뒷면: 회색 |

### 특수 연방 토큰 8종 (잃어버린 함대)

| ID | 효과 | 면 상태 |
|----|------|--------|
| `SFT-TECH-INSTANT` | 기술 타일 즉시 획득 (토큰 즉시 뒤집기로 고급 기술 획득 가능) | 앞면: 녹색 / 뒷면: 회색 |
| `SFT-08-CRED8` | 8점 + 8크레딧 | 앞면: 녹색 / 뒷면: 회색 |
| `SFT-04-ORE2-QIC1` | 4점 + 2광석 + 1정보큐브(QIC) | 앞면: 녹색 / 뒷면: 회색 |
| `SFT-08-PWR2-Z3` | 8점 + 파워 토큰 2개 생성(III구역) | 앞면: 녹색 / 뒷면: 회색 |
| `SFT-MINE-NAV-FREE` | 항해 거리 제한 없이 광산 건설(테라포밍 비용 지불, 가이아 행성 QIC 1, 본인 가이아포밍 행성은 QIC 추가 비용 없음) | 앞면: 녹색 / 뒷면: 회색 |
| `SFT-TF3-FREE-MINE` | 비용 없이 3테라포밍 후 광산 즉시 건설 | 앞면: 녹색 / 뒷면: 회색 |
| `SFT-06-KNOW4` | 6점 + 4지식 | 앞면: 녹색 / 뒷면: 회색 |
| `SFT-12-GREEN` | 12점 | 앞면: 녹색 / 뒷면: 회색 |

### 면 상태와 비용 소모

**앞면(녹색 면):**
- 연방 토큰을 획득한 직후의 기본 상태
- 인쇄된 즉시 점수/자원을 획득한다.
- 이후 아래 둘 중 하나의 비용으로 한 번 사용할 수 있다.
  - 고급 기술 타일 획득
  - 연구 트랙 5레벨 도달
- 비용으로 사용하면 해당 토큰을 회색 면으로 뒤집는다.

**뒷면(회색 면):**
- 이미 고급 기술/연구 5레벨 비용으로 사용된 상태
- 추가 고급 기술/연구 5레벨 비용으로 다시 사용할 수 없다.
- 단, 별도 효과가 "연방 토큰 효과 재발동"을 지시하는 경우에는 재발동 대상으로 선택 가능하다.

### 재발동 규칙

- 연방 토큰 효과 재발동은 토큰별로 게임 중 1회만 가능하다.
- 재발동 시 선택한 토큰에 인쇄된 점수/자원을 다시 획득한다.
- 재발동 시 토큰의 앞/뒷면 상태는 변경되지 않는다.

### 12점 토큰 예외

- `BFT-12-GRAY`는 양면 회색이므로 고급 기술/연구 5레벨 비용으로 사용할 수 없다.
- `BFT-12-GRAY`도 재발동 대상에는 포함되며, 재발동 시 12점을 다시 획득한다.
- `SFT-12-GREEN`은 앞면이 녹색이므로 다른 녹색 연방 토큰과 동일한 소모/뒤집기 규칙을 따른다.

## 상태 요소

### 연방 토큰 state 모델 예시

- `federation.tokens[].tokenId`: 연방 토큰 ID (`BFT-*`, `SFT-*`)
- `federation.tokens[].face`: 토큰 면 상태 (`GREEN`, `GRAY`)
- `federation.tokens[].isUsedForCost`: 고급 기술/연구 5레벨 비용으로 사용했는지 여부
- `federation.tokens[].reactivationUsed`: 토큰별 재발동 사용 여부(게임 중 1회)
- `federation.tokens[].source`: 토큰 출처 (`BASE_FEDERATION`, `SPECIAL_SPACESHIP`, `GLEENS_UNIQUE`, `TERRAFORMING_LV5`)

### 공급량 state 모델 예시

- `federation.tokenSupply.basic[BFT-07-ORE2]`: 남은 개수 (초기 3)
- `federation.tokenSupply.basic[BFT-07-CRED6]`: 남은 개수 (초기 3)
- `federation.tokenSupply.basic[BFT-08-QIC1]`: 남은 개수 (초기 3)
- `federation.tokenSupply.basic[BFT-08-PWR2-Z1]`: 남은 개수 (초기 3)
- `federation.tokenSupply.basic[BFT-12-GRAY]`: 남은 개수 (초기 3)
- `federation.tokenSupply.basic[BFT-06-KNOW2]`: 남은 개수 (초기 3)
- `federation.tokenSupply.special[SFT-*]`: 남은 개수 (종류별 초기 1)

## 획득 이벤트 위치

- 연방 형성 시 토큰 획득: `docs/rules/actions/federation.md`
- 테라포밍 5레벨 토큰 획득: `docs/rules/actions/research.md`
- 글린 고유 토큰 획득: `docs/rules/factions/index.md`
- 잃어버린 함대 우주선 슬롯 토큰 획득: `docs/rules/lost-fleet/index.md`

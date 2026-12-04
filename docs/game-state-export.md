# Game State JSON 저장

**상단 Game State 저장**은 현재 엔진이 관리하는 전체 상태를 검증한 뒤 JSON으로 내보낸다. 파일명은 `gaia-{모드}-{인원}p-round-{라운드}-turn-{턴}-game-state.json`이다. 기존 맵 전용 JSON과 다른 포맷이다. 로컬 테스트 화면 `/?testState=final-round`에서 샘플과 파일을 불러올 수 있다. 온라인 방에 상태를 주입하는 기능은 아니다.

## 파일 구조

- `format`: `gaia-project-game-state`
- `schemaVersion`: 저장 봉투 포맷 버전, 현재 **2**. 내부 GameState(1)/MapState의 schemaVersion과 별개다.
- `versions`: `setup`, `mapGenerator`, `engine`, `rules`, `catalog`. 현재 엔진·규칙 계약과 구성품 카탈로그 식별값을 비교한다.
- `gameState`: **권위 있는 원본**. `GameState` 전체를 복제하며 필드를 선별해서 버리지 않는다. 엔진에서 게임을 이어갈 때 이 객체를 사용한다.
- `derived`: 좌표·수입·점수·행동 분석용 파생 정보. 원본과 중복되며 게임 복원에 사용하지 않는다.
- `reference`: 기술·유물 이름, 연방 보상, 모드별 부스터 효과·수입 사전. 이미지 경로와 바이너리는 포함하지 않는다.

## 원본에 보존되는 상태

| 영역 | 경로와 내용 |
|---|---|
| 모드·맵·함대 위치 | `map`: 섹터 종류, ID, 면, 중심 axial 좌표, 회전, 인원수, 소행성 목표 설정. 함선은 Interspace 섹터 ID와 위치로 보존 |
| 건물·행성·토큰 | `structures`, `planetOverrides`, `gaiaformersOnBoard`, `spaceStations`, `powerRings`: 소유자·종류·좌표·공유 광산·잃어버린 행성·학원 종류 포함 |
| 플레이어 | `players`: ID, 좌석 번호, 종족 ID, 색, 모든 자원/승점, 파워 I·II·III, 브레인스톤·가이아 구역, 연구 6트랙, 건물/가이아포머 공급 |
| 순서·라운드 | `playerOrder`, `firstPlayerId`, `round`, `action`: 현재 턴, 단계, 부스터 선택 순서, 선택/남은 부스터, 수입 처리 기록·미처리 선택·상대 파워 충전 요청 |
| 시작 배치 | `placement`: 배치 목록·현재 인덱스·완료 여부 |
| 종족별 테라포밍 | `terraforming`: 셔플된 색 순서와 비싼 행성 종류 |
| 기술 | `main.technologySlots`, `main.technologies`: 트랙/자유/함선 슬롯, 남은 수량, 획득 기술·덮임 여부 |
| 연방 | `main.federationSupply`, `reservedFederation`, `federationTokens`, `federations`: 공급·녹색 면·소속 건물·위성·정거장 |
| 함선·유물 | `main.explored`, `shipSlots`, `artifacts`, `ownedArtifacts`, `virtualMines`: 탐사 이력, 셔틀 자리, 유물 공급·보유·유물 광산 |
| 행동 사용 기록 | `main.used`: 공용 파워/QIC/함선 행동은 행동 ID, 개인 특별 행동은 `플레이어ID:행동ID`로 보존. `main.passed`는 해당 라운드 패스 순서 |
| 후속 입력 | `main.pending`, `holdTurn`, `postAction`, `revision`: 기술/연구/추가 건설/가이아 반환 등 미완료 입력과 턴 종료 대기 |
| 점수 타일·종족 보드 상태 | `main.roundScoring`, `finalScoring`, `finalScores`, `economySide`, `tinkerTiles`, `tinkerSelected`, `academy`, `gaiaFormers` 등 모든 나머지 필드 |

`main.used`는 엔진의 1회 사용 제한 기록이다. 성공한 행동 이력은 `history`에 별도로 저장한다. 이전 저장 파일에 이력이 없으면 과거 행동을 추측해 복원하지 않는다. 화면 탭, 팝업, 클릭한 칸, 확정하지 않은 연방 편집 경로는 게임 상태가 아니므로 저장하지 않는다.

## AI 분석용 파생 정보

- `derived.cells`: 빈 우주까지 모든 맵 칸. 전역·로컬 좌표, 섹터 종류, 원래/현재 행성, 맵 안의 이웃 좌표, 건물과 현재 파워 가치, 가이아포머·정거장·파워링, 연방 소속·위성 여부, 함선 ID.
- `derived.players`: 종족 이름·모행성·물리 보드 ID, 식민지 실적, 연구 레벨 기준 항법 거리/테라포밍 광석, 최종 목표별 현재 실적과 거리 목표 참가 자격, 개인 특별 행동 사용 ID.
- `derived.players[].income`: **현재 건물·연구·기술·부스터에 따른 수입 전망**의 출처별 내역·합계와 글린 QIC 변환 후 합계. 자원 상한·파워 충전 선택 전의 값이며, 실제 다음 라운드 전에 부스터나 건물이 바뀔 수 있다. 이미 받은 수입(`recordThisRound`)과 현재 미처리 수입(`remainingThisPhase`)은 별도다.
- `derived.ships`: 함선 위치와 탐사자·점유 셔틀 자리·함선 기술·연방 공급·Twilight 유물.
- `derived.publicActions`: 해당 모드/인원의 공용 파워·QIC·함선 행동과 비용·효과·사용 여부. `used: false`가 현재 합법이라는 의미는 아니다. 자원·탐사·차례 등의 제약은 엔진으로 확인한다.
- `derived.roundMissions`, `finalMissions`: 선택한 타일의 의미와 점수·중립 기준값. 최종 목표 실적은 실제 종료 채점과 같은 `finalObjectiveValue` 함수를 사용한다.
- `derived.legalActions`: 현재 입력 주체의 엔진 기본 합법 행동 후보. `derived.initialPlacementActions`는 시작 배치 후보다. 임의 연방 경로·일부 토큰 조합은 모든 경우를 열거하지 않는다. AI가 구성한 후보는 기존 `previewGameAction`/`getLegalGameActions(..., candidates)`로 검증해야 한다.
- `derived.actionSpace.exhaustive`: **false**. 기본 후보 배열을 완전한 MCTS 행동 공간이나 학습용 행동 마스크로 사용하면 안 된다. 전체 후보 생성과 정책/방문 횟수 분포 기록은 후속 작업이다.

## 같은 상태에서 계속 실행하기

앱 내부와 호환되는 저장 파일의 `gameState`를 사용한다. `derived`를 원본으로 되돌려 합치거나 셋업을 다시 실행하지 않는다.

```ts
const game = loadGameSnapshot(savedJson);
const candidates = getLegalGameActions(game);
const next = executeGameAction(game, candidates[0]);
```

`loadGameSnapshot`은 버전 확인과 `validateGameState`를 먼저 실행한다. 필수 필드·자원/연구 범위·모드별 종족 배정·맵·순서·좌표·구조물 공급/학원·탐사와 셔틀 슬롯·후속 입력·보유 기술/연방 참조 등을 검사한다. 오류에는 잘못된 필드 경로가 포함된다. `serializeGameSnapshot`도 같은 검증을 수행하며, `createGameSnapshot`은 이미 신뢰하는 상태의 분석용 뷰를 만드는 함수다. 수입·충전·후속 선택은 현재 단계부터 이어간다.

새 형식의 버전 항목 중 하나라도 다르면 거절한다. `src/game/compatibility.ts`의 엔진 버전은 전이 로직 변경 시, 규칙 버전은 해석된 규칙 계약 변경 시 올려야 한다. 카탈로그 식별값은 구성품 데이터로 계산하며 소스 코드 전체의 지문은 아니다.

이전 봉투 형식 1은 셋업 `1.5.0`, 맵 생성기 `2.2.0`인 파일만 상태 검증 후 읽는다. `loadGameSnapshotDetailed`는 `legacy-unverified-engine`과 경고를 반환하고 테스트 화면에 표시한다. 기존 파일에 없던 엔진·규칙 버전이나 행동 요청은 추측하지 않는다. 알려지지 않은 이전 버전의 자동 마이그레이션은 제공하지 않는다. 온라인 서버의 `.local/rooms.json`은 별도 방 저장 형식이며 이 봉투의 마이그레이션 대상이 아니다.

검증 통과는 **현재 상태의 구조와 교차 필드 일관성**을 뜻한다. 모든 필드를 일관되게 조작한 파일의 과거 합법성이나 모든 종족 규칙의 정확성을 증명하지 않는다. 학습 자료에는 아래 재현 검증과 데이터 출처를 함께 사용한다.

## 검증

본판/확장 × 2/3/4인에서 시작 배치·부스터 선택·수입·행동 단계의 JSON 왕복과 같은 행동 실행 결과를 비교한다. 변환/잃어버린 행성·공유 광산·위성·파워링·함대·사용된 행동·후속 입력·종료 점수 보존도 검사한다. 저장은 원본을 변경하지 않고, 원본/파생 데이터는 서로 객체 참조를 공유하지 않는다.

2026-11-22 보완 검증: 전체 **563개** 테스트, 타입 검사·빌드, 정적 렌더 통과. 이 중 18종족의 정상 진행/특수 상황 147개, 잘못된 상태/호환성/재현 검사 44개를 포함한다. 기존 진단에서 수용되던 잘못된 파일 10종은 모두 거절된다. `public/test-states/final-round.json`은 310개 실제 요청으로 재생성했으며 같은 6라운드 배치·점수다. 이번 보완에서는 브라우저 다운로드나 파일 선택을 직접 조작하지 않았다. 결과와 한계는 `test-results/game-state-audit/hardening-report.json`에 기록한다.

## 게임 히스토리

`gameState.history`는 시작 구조물 배치와 `executeGameAction`의 성공한 요청마다 순번·라운드·턴·플레이어·행동 종류·설명·좌표 및 플레이어별 자원/파워 구역 변화를 기록한다. 새 기록의 **`request`**에는 실제 요청 전체를 독립 복제해 보존한다. 토큰 분배, 브레인스톤 사용, 충전 선택 번호, 자유 행동 횟수, 턴 종료 대기 값도 포함된다. 미리보기와 거절된 요청은 원본 기록을 변경하지 않는다. 후속 입력이 남은 행동은 대기 상태를 명시한다. 수입은 여러 플레이어의 변화를 함께 기록할 수 있다.

결정적 JSON 재현을 위해 시스템 시간은 기록하지 않는다. 예전 JSON의 `history` 부재는 허용하고 이후 행동부터 새 기록을 시작한다. 하위 엔진 함수를 직접 호출하는 개발용 코드는 기록 경로를 우회할 수 있으므로 실제 게임 실행은 `executeGameAction` 또는 시작 배치의 `applyInitialPlacement`를 사용한다. 일시적인 중앙 알림은 표시하지 않으며 행동 내역은 보드 하단 히스토리에서 확인한다.

## 체크포인트에서 행동 재현

`src/game/replay.ts`의 `createGameReplay(initialState, requests)`는 검증된 체크포인트, 버전, 실제 요청, 각 전이의 전후 상태 식별값, 최종 상태 식별값을 별도 `gaia-project-replay` 형식으로 만든다. `replayFromHistory(initialState, finalState)`는 이후의 연속된 `history.request`로 같은 자료를 만들고 최종 상태 일치까지 검사한다. 요청이 빠진 이전 기록은 재현 자료로 변환하지 않는다.

```ts
const record = replayFromHistory(initialState, finalState);
const restored = replayGame(JSON.parse(JSON.stringify(record)));
```

`replayGame`은 버전, 초기 상태, 모든 요청의 합법성, 중간 및 최종 상태를 확인한다. 셋업 랜덤 생성을 다시 실행하지 않는다. 체크포인트 이전 기록의 합법성을 증명하는 기능은 아니다. 식별값은 정렬된 JSON의 FNV-1a 32비트 체크섬이며 보안 서명이나 충돌 없는 데이터베이스 키가 아니다. Qdrant 적재용 벡터 인코더·강한 중복 식별키·정책/방문 분포·훈련 데이터 출처 관리는 아직 구현하지 않았다.

## AI 방의 대국 기록

11C부터 `src/ai/observation.ts`의 `observeGame`으로 현재 선택권자 관점의 전략 관측을 별도로 만든다. 여섯 연구 트랙·실제 칸 배치·수입·함대·후속 선택을 유지하고 히스토리 설명·화면 메타데이터는 제외한다. 고정 차원 검색 벡터는 아직 아니다. 새 `baseline-v2` 결정 기록에는 관측 버전/검사값과 실제 검토한 행동 후보·출처·생략 이유를 담으며 원본 상태는 기존 요청열로 재현한다. FNV 검사값은 진단용으로만 쓰고 Qdrant의 중복 식별키로 사용하지 않는다.

AI 방의 **대국 기록 저장**은 GameState 스냅샷과 별개의 기록이다. 초기 상태·확정 요청열·정책 설정·대국 출처·오류 이력·종료 결과를 보존하며 다운로드 전에 위 재현 경로로 최종 상태 일치를 검사한다. 종료 처리 시에도 검증해 `completionVerification: "replayed-identical-state"`를 기록한다. GameState에는 AI/방 메타데이터나 인증 정보를 넣지 않는다. 저장 위치·복구·실행 방법은 [AI 대국](multiplayer.md#ai-대국)을 참고한다.

## 행동 선택 중 저장

본게임 행동 선택은 UI의 `ActionDraft`에서 미리 실행하며 확정 전에는 기존 GameState를 변경하지 않는다. `이전 단계`는 마지막 선택 전의 미리보기로, `차례 처음으로`는 미확정 선택을 시작한 상태로 돌아간다. `확인`은 원본 상태가 같은지 검사하고 선택 요청들을 기존 엔진에서 재실행한다. 후속 선택이 남으면 확정할 수 없다. 상대 파워 응답은 확정 후 처리한다. 주 행동 확정 뒤에는 `main.postAction` 상태에서 자유 행동과 명시적인 `END_TURN` 선택을 기다리며 자동으로 다음 차례로 넘기지 않는다. 패스는 기존 규칙대로 차례를 넘긴다.

저장과 히스토리에는 확정된 GameState만 사용한다. 미확정 자원·구조물·타일 변화와 경로는 저장하지 않는다. 확인으로 이미 적용한 행동이나 상대의 응답은 되돌릴 수 없다. 시작 배치·부스터 선택·수입은 기존 즉시 처리 방식을 유지한다.

## 브라우저 창을 보면서 검증하기

프로젝트 터미널에서 다음 명령을 실행한다. 테스트가 Vite 서버를 `127.0.0.1:4175`에 직접 시작하므로 서버를 따로 실행할 필요가 없다. 온라인 방 대신 로컬 테스트 화면을 사용한다.

```sh
npm run test:state:watch
```

Playwright Chromium이 설치되어 있으면 사용하며, macOS에서 Chromium이 없고 Google Chrome이 설치되어 있으면 Chrome을 사용한다. 둘 다 없으면 `npx playwright install chromium`으로 테스트 브라우저를 설치한다. `GAIA_BROWSER_CHANNEL=chrome npm run test:state:watch`으로 Chrome을 명시할 수도 있다. 기존 개인 브라우저 프로필 대신 독립 테스트 프로필로 실행한다.

창에는 진행 단계가 표시되고 동작 사이에 지연이 들어간다. 완료 또는 검증 실패 후 창을 유지한다. 창을 닫거나 터미널에서 Enter를 누르면 테스트 브라우저와 서버가 종료된다. 검사 중에는 자동 클릭과 충돌하지 않도록 관찰하고, 완료 후 직접 화면을 살펴본다.

```sh
# 더 천천히: 브라우저 동작 간 600ms, 단계 안내 후 2500ms
npm run test:state:watch -- --slow-mo 600 --step-delay 2500
# 창 없이 같은 검사 실행
npm run test:state:browser
```

검사 순서는 실제 6라운드 샘플 로드 → 칸 클릭 → 6개 연구 트랙 레벨 확인 → Game State 다운로드 → 해당 파일 업로드 및 전체 원본 상태 일치 → 음수 광석 파일 거절 및 기존 상태 유지 → 390×844 화면/팝업 경계 → 마지막 패스 선택/확인/종료다. 데스크톱은 1440×1000이다. 확인 전 다운로드에는 미확정 패스가 포함되지 않는지, 종료 후에는 엔진으로 계산한 전체 상태와 같은지도 확인한다.

결과는 실행별 `test-results/state-browser/<실행 시각>/`에 저장한다. `report.json`의 `status`, 단계별 PNG, 실제 다운로드 JSON, `trace.zip`을 확인한다. 실패한 실행은 `failed`와 실패 단계/오류를 기록하며, 화면이 열렸다면 실패 스크린샷도 남긴다. `npx playwright show-trace <trace.zip 경로>`로 클릭·DOM·스크린샷 기록을 다시 볼 수 있다. 이 전용 검사는 기존 `test:browser` 전체 UI 스크립트와 별개다.

2026-11-22 실행 환경에서는 서버 포트 열기(`listen EPERM`)와 Chrome 실행(`Permission denied`, `SIGABRT`)이 차단되어 실제 브라우저 검증은 완료하지 못했다. 스크립트 구문 검사와 실패 결과 기록은 확인했으며, 화면 검증 성공 여부는 로컬 실행 결과로 확인해야 한다.

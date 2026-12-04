# 게임 이미지 자산

룰북의 구성품 분류에 맞춰 정리한 이미지 원본이다. 개별 타일에는 고유 이름이 인쇄되어 있지 않으므로, 파일명은 그림의 효과·대상을 나타내는 영문 설명이며 공식 타일 ID가 아니다. 본판 2·23–24쪽, 잃어버린 함대 2–3·14–15쪽의 구성품 명칭과 도판을 참조했다.

## 디렉토리

| 경로 | 구성품 | 이미지 수 |
|---|---|---:|
| `standard_technology_tiles/base/` | 기본 기술 (Standard Tech Tiles) | 9 |
| `standard_technology_tiles/lost_fleet/` | 확장 기본 기술 | 3 |
| `advanced_technology_tiles/base/` | 고급 기술 (Advanced Tech Tiles) | 15 |
| `advanced_technology_tiles/lost_fleet/` | 확장 고급 기술 6종 + 행성 종류 패스 기술 교체본 | 7 |
| `round_boosters/base/` | 라운드 부스터 (Round Boosters) | 10 |
| `round_boosters/lost_fleet/` | 확장 라운드 부스터 | 4 |
| `round_scoring_tiles/base/` | 라운드 점수 타일 (Round Scoring Tiles), 서로 다른 도안 기준 | 9 |
| `round_scoring_tiles/lost_fleet/` | 확장 라운드 점수 타일 | 3 |
| `final_scoring_tiles/base/` | 최종 점수 타일 (Final Scoring Tiles) | 6 |
| `final_scoring_tiles/lost_fleet/` | 확장 최종 점수 3종 + 행성 종류 교체본 2개 이미지 | 5 |
| `federation_tokens/base/` | 본판 일반 6종·글린 전용 앞/뒷면 | 14 |
| `federation_tokens/lost_fleet/` | 금색 테두리 연방 토큰 8종 앞·뒷면 (Federation Tokens) | 16 |
| `artifacts/lost_fleet/` | 유물 토큰 (Artifact Tokens) | 13 |
| `tokens/base/` | 행동 사용 표시 PNG·가이아포머 PNG·가이아 행성 마커 PNG·이전 행동 표시 SVG·이전 가이아포머 PNG·브레인스톤 PNG·하이브 우주 정거장 PNG·연방 표시 PNG | 8 |
| `tokens/lost_fleet/` | 직접 제작한 탐사 셔틀 SVG | 1 |
| `boards/base/` | 연구 보드 | 1 |
| `boards/lost_fleet/` | 경제 A/B·식민지화 오버레이 | 3 |
| `spaceships/lost_fleet/` | 함선 보드 | 4 |
| `sector_tiles/main_tiles/` | 일반 섹터 (Space Sector Tiles) | 13 |
| `sector_tiles/deep_sector_tiles/` | Deep Space Sector Tiles | 16 |
| `sector_tiles/interface_tiles/` | Interspace Tiles | 10 |

목록에 등록한 이미지는 보관본을 포함해 총 181개다. `base`와 `lost_fleet`는 이미지의 구성품 판본을 구분한다. 확장에서도 본판 구성품을 함께 사용한다. 고급 기술의 행성 종류 패스 타일은 본판·확장 이미지를 각각 확보했다. 최종 점수의 행성 종류 타일은 본판·확장 모두 확보했다. 본판 일반 연방 토큰 6종과 글린 전용 토큰의 앞·뒷면을 확보했다.

## 파일명과 기존 경로

- `action_`: 특별 행동, `income_`: 수입, `pass_`: 패스 보상, `build_`: 건설 시 효과. 그 외 기술·유물 이름은 보상 대상 또는 즉시 효과를 나타낸다.
- 광석 `ore`, 지식 `knowledge`, 크레딧 `credits`, QIC `qic`, 의회 `planetary_institute`, 학원 `academy`, 연구소 `research_lab`, 교역소 `trading_station`을 사용한다.
- `bonus_tiles` → `round_boosters`, `round_missions` → `round_scoring_tiles`, `final_missions` → `final_scoring_tiles`.
- `tech_tiles` → `standard_technology_tiles`, `advanced_tech_tiles` → `advanced_technology_tiles`, `ships_federal_tokens` → `federation_tokens`.
- 기존 루트의 `sector_tiles/` → `assets/sector_tiles/`. 맵 데이터와 기존 마일스톤의 호환을 위해 `main_tiles`, `deep_sector_tiles`, `interface_tiles` 분류 및 PNG 파일명은 유지했다. `interface_tiles`에 있는 타일의 게임 데이터 종류와 공식 명칭은 **Interspace**다.
- 섹터 ID·사용 면·좌표·회전값 및 저장 JSON 형식은 변경하지 않는다. `src/assets.ts`가 새 경로의 PNG를 Vite URL로 가져온다.
- 라운드 부스터 14종은 마일스톤 07에서 타일 ID와 연결해 선택·소유 화면에 표시한다. 점수·기술 타일과 연구·함선 보드의 연결은 아래 항목을 참조한다. 기존 `structures/`의 구조물 이미지는 이번 이동 범위 밖이다.

[전체 이동 목록과 무결성 정보](catalog.json)에 이미지별 `previousPath`(이전 저장소 경로), `path`(`assets/` 기준 현재 경로), 분류, 판본, 원본 크기, SHA-256을 기록했다. 모든 파일은 이미지 바이트를 변경하지 않고 이동했다. 이 목록은 자산 이력이며 게임 규칙 데이터가 아니다.

## 이미지와 확인된 규칙의 차이

아래 차이는 제공된 PNG를 직접 확인한 결과다. 숫자를 근거 없이 파일명에 확정하지 않았으며, 이미지나 사용자 확인 규칙을 변경하지 않았다. 실제 게임 효과는 [규칙 문서](../docs/rules/index.md)를 따른다. UI에 연결하기 전 해당 그림의 판본을 확인하거나 올바른 이미지로 교체해야 한다.

| 현재 이미지 | 이미지에 표시된 값 | 사용자 확인 규칙 |
|---|---|---|
| `advanced_technology_tiles/lost_fleet/pass_deep_space_sectors.png` | 패스 시 Deep Space 섹터당 2승점 | 3승점 |
| `federation_tokens/lost_fleet/power_tokens_area_iii.png` | 7승점·III구역 토큰 2개 | 8승점·III구역 토큰 2개 |
| `federation_tokens/lost_fleet/knowledge.png` | 4승점·지식 4 | 6승점·지식 4 |

검증: `npm test`에서 목록과 실제 이미지의 일치·해시·크기 및 맵 자산을 검사한다. `npm run build`로 섹터 이미지 번들링을, `npm run test:browser`로 실제 맵 이미지 로딩·클릭·JSON 저장을 확인한다.

이번 정리 검증 결과: `npm test` 123개 통과, `npm run build` 통과, `npm run test:render`에서 본판·확장 2·3·4인의 맵·시작 배치·광산 건설·UI 렌더링 통과. `npm run test:browser`는 개발 서버의 `127.0.0.1:4173` 바인딩이 실행 환경에서 `EPERM`으로 거부되어 실제 브라우저 검증을 완료하지 못했다.

## 점수 타일 연결 (마일스톤 10)

실제 타일 ID·경로·중립 기준값은 `src/game/scoring-tiles.ts`에 연결되어 있다. `trading3`(교역소 3점)는 추가된 `round_scoring_tiles/base/trading_station_3vp.png`에 연결했다. `types`는 본판 `final_scoring_tiles/base/final_planet.png`(중립 5), 확장 `final_scoring_tiles/lost_fleet/final_planet_lostfleet.png`(중립 6)에 각각 연결했다. 기존 확장 `planet_types.png`는 보존하지만 현재 화면에서는 새 이미지를 사용한다. 동일 다인 효과를 가진 `large`와 `large-2`는 의회·아카데미 5점 PNG 한 개를 공유한다. 점수판 배경/확장 보조판 이미지도 없다. 누락 이미지와 검증 결과는 [마일스톤 10 기록](../docs/10-scoring-tile-setup-notes.md)에 정리했다.


## 연구 보드 이미지

- `boards/base/research_board.jpg`: JPEG 원본에 맞춰 확장자를 정리했다. 본판 연구 보드. 본판·확장 공용 바탕.
- `boards/lost_fleet/economy_overlay_b.png`: 확장 경제 B면(3·4레벨 승점 1 수입). A면은 추가된 `boards/lost_fleet/economy_overlay_a.png`를 사용한다. 저장된 `main.economySide`를 따르며 다시 추첨하지 않는다.
- `boards/lost_fleet/colonization_overlay.png`: 확장 식민지화 안내판. 연구 보드 하단 본판 QIC 행동 위에 배치한다.

루트의 연구 보드·오버레이를 위 경로로 이동했으며 이미지 바이트는 변경하지 않았다. 연구 보드의 플레이어 표시는 기존 `players[].research`를 읽는다. 보드 탭 전환은 게임 상태를 변경하지 않는다. 배치 근거는 확장 룰북 PDF 6쪽이며, 경제 A/B 수입값은 `docs/rules/actions/research.md`의 사용자 확인값을 따른다.


## 연구 보드 기술 타일 연결

`src/game/technology-assets.ts`에서 기존 기술 ID를 실제 PNG에 연결한다. 연구 보드의 기본 9칸(트랙별 6칸 + 자유 3칸)과 고급 6칸은 `main.technologySlots`에 저장된 셋업을 표시한다. 확장 추가 고급 기술은 점수판 전용 영역에, 함선 기본 기술은 잃어버린 함대 탭의 해당 함선 위에 표시하며 연구 트랙 칸에 섞지 않는다. 소진된 슬롯은 이미지를 표시하지 않는다. `pass-types`는 모드에 따라 `advanced_technology_tiles/base/pass_planet_types.png`와 `advanced_technology_tiles/lost_fleet/pass_planet_types.png`를 각각 사용한다. `pass-deep` PNG의 인쇄값과 확인된 규칙의 차이는 위 판본 주의사항을 따른다. 셋업 배치는 본판 PDF 5쪽·확장 PDF 3, 5–6쪽에 따른다.

## 함선 보드 연결

루트의 `lost_fleet_rebellion.png`, `lost_fleet_tf_mars_eclipse.png`, `lost_fleet_tf_mars.png`, `lost_fleet_twilight.png`를 `spaceships/lost_fleet/`의 `rebellion.jpg`, `eclipse.jpg`, `tf_mars.jpg`, `twilight.jpg`로 이동했다. 이미지의 실제 인코딩은 JPEG이므로 확장자도 맞췄다. Eclipse는 이미지에 인쇄된 명칭으로 확인했다. 모든 원본 바이트를 유지한다.

`src/FleetBoard.tsx`에서 게임 함선 ID에 연결하며 확장 전용 **잃어버린 함대** 탭에 현재 맵에 포함된 함선만 표시한다. 보드 이미지는 표시용이며 행동 실행·사용 표시를 새로 구현하지 않는다. `catalog.json`의 `previousPath`는 최초 경로를 보존한다.

함선 기본 기술은 셋업 시 저장된 `main.technologySlots[].ship` 배치를 표시한다. 확장 룰북 PDF 6쪽에 따라 2인은 Eclipse·T F Mars에 2종, 3·4인은 Rebellion을 포함해 3종을 무작위로 배치한다. Twilight에는 기술을 두지 않는다. 탭 전환·JSON 복원 시 다시 추첨하지 않으며 소진된 기술 이미지는 표시하지 않는다.

함대 전용 연방 토큰 8종과 유물 13종의 ID·이미지 연결은 `src/game/fleet-assets.ts`에 있다. 확장 룰북 PDF 6쪽 기준으로 저장된 `main.federationSupply`의 함선별 토큰(2인 3개, 3·4인 4개)과 `main.artifacts`(플레이어 수만큼)를 함선 보드에 표시한다. 공급이 소진된 연방 토큰과 획득한 유물은 표시하지 않는다. 무작위 추첨은 기존 셋업에서 한 번만 수행한다. 인쇄 수치와 사용자 확인 규칙의 차이는 위 표를 유지하며 실제 효과는 엔진·규칙 문서를 따른다.

함선의 기술·연방 토큰·유물과 공용 행동 칸, 연구 보드 하단 파워/QIC 행동 칸은 클릭 또는 Enter/Space로 정보를 연다. `BoardAction`은 기존 합법 행동 목록과 `previewMainAction`·`ActionButton`을 재사용하므로 유물의 파워 토큰 조합과 타클론 브레인스톤 선택도 기존 처리를 따른다. 연방 토큰은 연방 보상 선택 단계에서만 획득할 수 있다. 사용한 공용 행동은 어둡게 표시하며 확장에서는 연구 보드의 본판 QIC 행동을 노출하지 않는다. 근거: 본판 PDF 15·23쪽, 확장 PDF 6·9–10쪽. 실제 브라우저 검증은 실행 환경의 서버 바인딩 EPERM으로 완료하지 못했다.

## 직접 제작한 표시 토큰

- `tokens/lost_fleet/exploration_shuttle.svg` (이전 대체 이미지, 현재 화면에서는 사용하지 않음): 확장 PDF 3쪽 구성품 및 9쪽 배치 도판을 참고해 제작한 SVG이다. 공식 원본을 추출한 이미지가 아니다. 플레이어 색으로 몸체를 채색하며 외곽선·입체 면·조종석을 함께 표시한다. `main.shipSlots[함선ID]` 순서대로 각 함선 보드의 1–4번 칸에 놓는다. 모웨이드의 시작 셔틀도 같은 저장 상태를 사용한다.
- `tokens/base/action_used.svg`: 본판 PDF 2쪽 구성품의 회색 팔각 테두리·보라색 중앙을 참고해 제작했다. 사용 표시 근거는 본판 15–16쪽과 확장 10쪽이며, 다음 라운드 준비 시 제거한다(본판 17쪽). 공용 행동은 `main.used`의 행동 ID, 부스터는 `플레이어ID:행동ID`로 표시한다. 함선·연구 보드의 행동 그림과 부스터의 주황 행동 그림 위에 덮으며 클릭은 유지한다.

두 SVG는 `catalog.json`에 `origin: original-vector`로 구분했다. 저장 JSON에 이미지나 별도 표시 상태를 추가하지 않으며 기존 탐사·사용 상태를 그대로 재현한다.

## 추가 고급 기술 조건 이미지

사용자 확인(2026-11-14): `advcond_shuttle.png`는 함선 3곳 탐사, `advcond_vp.png`는 25승점 달성 조건이다. 각각 `advanced_technology_conditions/lost_fleet/explore_three_ships.png`, `reach_25_vp.png`로 이동했으며 원본 바이트를 유지했다. 현재 엔진의 조건에 맞춰 2인은 25승점, 3·4인은 함선 3곳 탐사 이미지를 추가 고급 기술 아래에 같은 너비로 표시한다. 기술이 소진되면 조건 이미지도 숨긴다.

## 탐사 셔틀·가이아포머 PNG

- `assets/exploration_shuttle.png` → `assets/tokens/lost_fleet/exploration_shuttle.png`
- `assets/gaiaformer.png` → `assets/tokens/base/gaiaformer.png`

두 이미지의 원본 바이트와 파일명을 유지했다. `src/TokenSprite.tsx`에서 투명 여백을 제외한 영역을 표시하고, 노란색 원본의 명암을 유지하며 소유 플레이어 색과 밝은 윤곽선을 적용한다. 탐사 셔틀은 기존 SVG 대신 함선의 `main.shipSlots` 위치에, 가이아포머는 `gaiaformersOnBoard` 좌표의 기존 G 표식 대신 표시한다. 게임 상태와 저장 형식은 변경하지 않는다.

## 본판 연방 토큰 연결

`federation_tokens/base/`의 `fed_c.png`, `fed_k.png`, `fed_o.png`, `fed_pwt.png`, `fed_q.png`, `fed_vp.png`를 각각 `credits.png`, `knowledge.png`, `ore.png`, `power_tokens.png`, `qic.png`, `victory_points.png`로 바꿨다. 원본 바이트는 유지했다. `src/game/federation-assets.ts`에서 보상 ID와 연결한다.

본판 PDF 4쪽에 따라 기존 셋업의 `main.reservedFederation`을 테라포밍 5레벨에 표시하며 해당 종류의 중앙 공급은 2개, 나머지는 3개다. 본판·확장 모두 적용하고 화면에서 다시 추첨하지 않는다. 5레벨 보상 획득 후(`federationTokens`의 `source: research`)에는 숨긴다. 보상과 진입에 필요한 기존 녹색 토큰은 본판 15·22쪽 규칙을 따른다. 연방 획득·재발동 선택 버튼에도 실제 토큰 이미지를 표시한다.

- `assets/gaia_marker.png` → `assets/tokens/base/gaia_marker.png`: 가이아포밍 완료로 변환된 행성을 표시한다. 원래 가이아 행성이나 진행 중인 가이아 프로젝트에는 겹쳐 표시하지 않는다. 완성 후 가이아포머·건물 아래에 유지한다.

- `assets/action_marker.png` → `assets/tokens/base/action_marker.png`: 파워 액션·함선 행동·부스터 및 보유 기술의 특별 행동 사용 완료 표시. 기존 `action_used.svg`를 대체하며 해당 SVG는 이전 제작 자산으로 보존한다. 기존 사용 상태·라운드 초기화·덮개 애니메이션은 그대로 유지한다.

- `assets/Gaiaformation.png` → `assets/tokens/base/gaiaformer.png`: 현재 가이아포머 이미지. 투명 여백을 제외하고, 원본의 파란 채널 명암을 기준으로 소유 플레이어 색을 적용한다. 얇은 밝은 윤곽선을 더해 배경과 구분한다. 기존 이미지는 `tokens/base/gaiaformer_previous.png`로 보존한다. 가이아 행성 변환 표시는 별도의 `gaia_marker.png`다.

- `assets/Brainstone.png` → `assets/tokens/base/brainstone.png`: 타클론 브레인스톤 표시. 원본 보라색과 명암을 유지하고 투명 여백을 제외한다. 현재 위치한 I·II·III·가이아 구역에 표시하며 일반 파워 토큰 수와 분리한다.

- `assets/SpaceStation.png` → `assets/tokens/base/space_station.png`: 하이브 의회 특수 행동으로 빈 우주에 배치하는 우주 정거장. 맵의 기존 S 표시를 원본 이미지로 대체한다. `GameState.spaceStations`의 소유자와 좌표를 사용한다.

- `assets/RecordToken.png` → `assets/tokens/base/federation_marker.png`: 연방 기록 토큰. 본판 PDF 14쪽은 위성이 없는 연방에 사용하며, 웹 화면에서는 사용자 요청으로 위성 유무와 관계없이 모든 연방에 표시한다. `main.federations`에 저장된 연방별로 구조물(또는 우주 정거장) 옆에 하나를 표시한다. 보상 연방 토큰과 구분한다.

## 본판 연방 토큰 앞·뒷면 교체 (2026-11-30)

`assets/federation-tokens-v3/original/`와 `used/`를 `assets/federation_tokens/base/`로 통합했다. `FEDcre`, `FEDknw`, `FEDore`, `FEDqic`, `FEDpwt`, `FEDvps`는 각각 `credits`, `knowledge`, `ore`, `qic`, `power_tokens`, `victory_points`로 변경했다. 앞면은 `.png`, 사용한 뒷면은 `_back.png`다. 글린은 `gleens_federation_front/back.png`를 `gleens.png`, `gleens_back.png`로 연결했다.

기존 6종과 별도 `FEDgle` 도안은 `assets/archive/federation_tokens/base/`에 보존한다. 저장소 루트 `federation-tokens-v3/`의 파일은 SHA-256이 동일한 것을 확인하고 통합했으며 원래 경로는 catalog의 `duplicatePreviousPaths`에 남겼다. 보관본은 화면 번들에 포함하지 않는다.

플레이어 보유 토큰과 보상 재발동 선택은 저장된 `green` 값으로 실제 앞/뒷면을 표시한다. 공급·테라포밍 보상은 앞면이다. 본판 12점 토큰은 양면 회색이며, 뒷면이 없는 함대 토큰만 기존 회색 필터를 유지한다. 효과·공급·저장 형식은 변경하지 않았다.

검증 명령: `node --experimental-strip-types scripts/federation-assets-render-test.mjs`는 실제 구성요소 렌더링과 연구 실행에 따른 뒤집기를 확인한다. `node scripts/federation-assets-browser-test.mjs`는 독립된 테스트 화면을 1440×1000 / 390×844에서 확인하며 실제 방은 변경하지 않는다. 이번 실행 환경은 localhost 서버의 listen을 차단하여 브라우저 검증은 실행하지 못했다.


## 함대 연방 토큰 앞·뒷면 교체 (2026-12-04)

신규 `federation_tokens/lost_fleet/front/*.png` 8장은 `lost_fleet/*.png`로, `back/*.png` 8장은 `lost_fleet/*_back.png`로 이동했다. 효과별 파일명과 PNG 원본 바이트는 유지했다. 본판의 명명 방식 및 Vite 이미지 수집 경로와 통일했다. catalog에 신규 원본 경로·크기·해시와 교체된 앞면의 이전 메타데이터(`replacedArtwork`)를 기록했다.

함선 보드·메인 보드 바로 선택·공급은 앞면을, 플레이어 보유 토큰·재발동 선택은 저장된 `green`에 따라 실제 앞·뒷면을 표시한다. 함대 토큰에도 실제 뒷면이 생겼으므로 회색 필터를 적용하지 않는다. 플레이어 카드의 녹색/회색 텍스트는 제거하고 접근성 설명에 사용 가능 여부를 유지했다.

새 이미지도 지식 토큰 4승점, III구역 토큰 7승점으로 인쇄되어 있다. 위의 자산/규칙 불일치 기록은 계속 유효하며 이번 이미지 연결로 게임 효과나 저장 형식을 변경하지 않았다. 본판 토큰 이미지는 그대로 유지했다.

검증(2026-12-04): 자산 전체 해시·매핑·본판/확장 2·3·4인 함대 셋업 검사 24개, Vite를 통한 본판/함대 30개 앞·뒷면 렌더링과 함대 토큰의 연구 후 뒤집기·재발동 표시, 프로덕션 빌드 통과. 브라우저 스크립트는 `127.0.0.1:4188` listen 권한 오류로 실행하지 못했다. 로그는 `test-results/federation-assets/`에 기록했다.

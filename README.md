# Gaia Project Online

Vite + React + TypeScript로 구현한 가이아 프로젝트 맵·종족·시작 구조물 셋업과 본게임 메인 액션입니다. **본판 / 잃어버린 함대 × 2·3·4인**, 총 6가지 조합을 지원합니다.

자가 대국 실행·동시 작업자 설정·전체 상태 저장·경험 데이터 적재 명령은 [AI 명령어 사용법](docs/ai-commands.md)에 정리했습니다.

`ai:self-play`는 고정 정책의 기록 수집입니다. 실제 모델 학습과 비교는 `ai:improve`로 실행하며, 탐색 재분석·행동/가치 학습·좌석 교대 평가·채택 기준은 [AI 개선 실험](docs/ai-improvement.md)을 참고하세요. 학습 실행과 실력 향상은 구분하고, 증거가 부족한 모델은 자동 채택하지 않습니다.

자가 대국은 재사용 작업자 풀과 상태 계산 캐시로 실행합니다. 선택적 GPU 가치 모델의 장치 검사(`npm run ai:gpu:check`), 학습 및 새 방 적용 방법도 명령어 문서를 참고하세요. 기본 MCTS의 게임 규칙 실행은 CPU에서 처리하며, 현재 검증 환경의 실제 MPS 실행은 미완료입니다.

## 방 생성·참가로 플레이

```sh
npm install
npm run accounts:admin -- --username admin  # 최초 1회, 비밀번호를 터미널에서 입력
npm run build
npm start
```

`http://localhost:3001`에서 관리자 또는 발급받은 사용자 계정으로 로그인한 뒤 닉네임·모드·인원을 정해 방을 만들고, 다른 플레이어는 초대 링크나 방 코드로 참가합니다. 모든 인원이 모이면 방장이 시작합니다. 각자 자기 플레이어만 조작하며 확정된 상태를 서버에서 공유합니다. 같은 네트워크에서는 localhost 대신 서버 컴퓨터의 LAN 주소로 접속하세요. 인터넷 참가에는 별도 서버 배포가 필요합니다.

관리자 계정만 AI 모드를 사용할 수 있습니다. 관리자로 로그인한 뒤 AI와 플레이하려면 **참가 구성 → 나 + AI 3명**, AI끼리 대국을 보려면 **AI 4명 자가 대국 · 관전**을 선택하고 게임을 시작하세요. 본판·확장 2·3·4인을 지원하며 방장이 일시정지·재개하고 재현 가능한 대국 기록을 저장할 수 있습니다. 새 방에는 MCTS 정책을 적용하고 기존 기준선 방은 유지합니다. 새 자가 대국에는 시드 기반 후보 다양화와 방문 분포 확률 선택을 적용합니다. `GAIA_AI_CONCURRENCY=4 npm start`로 작업자 4개를 사용할 수 있고, 화면 없이 여러 실제 방을 실행·측정하려면 `npm run ai:self-play -- --games 4 --concurrency 4`를 사용합니다. Qdrant 경험 검색 연결은 구현했지만 현재 환경의 패키지 설치 제한으로 실제 DB 검증은 미완료이며 숙련자 실력도 아직 평가하지 않았습니다. [사용 방법](docs/multiplayer.md), [구현 범위와 검증](docs/milestones/11-ai-players-and-self-play.md).

서버는 방을 `.local/rooms.json`에 저장합니다. 같은 브라우저에서 초대 링크를 다시 열면 자기 자리로 재접속합니다. [실행·동기화·재접속 안내](docs/multiplayer.md)를 참고하세요.

계정 발급·비밀번호 초기화·HTTPS 배포 설정은 [관리자 발급 계정과 배포](docs/accounts-and-deployment.md)를 참고하세요. 일반 사용자의 AI 활성화 요청은 서버에서도 거절됩니다.

## 개발 실행

Node.js 22.18 이상이 필요합니다.

```sh
npm install
npm run accounts:admin -- --username admin  # 아직 관리자 계정이 없을 때만
npm run server  # 터미널 1
npm run dev     # 터미널 2
```

개발 화면 주소는 `http://127.0.0.1:5173`입니다. **방 만들기** 탭에서 모드·인원을 고르고 방을 만든 뒤 **게임 시작**을 누르면 새로운 맵·랜덤 종족이 확정됩니다. 혼자 모든 플레이어를 조작하려면 방을 만들 때 **혼자 플레이**를 체크하세요. 강조된 칸을 클릭해 상세를 확인한 뒤 칸 팝업의 **배치** 버튼으로 시작 구조물을 놓으세요. 각 플레이어의 차례가 자동으로 진행되어 시작 구조물 배치를 완료하면 마지막 플레이어부터 역순으로 라운드 부스터를 선택합니다. 타일 이미지를 누르면 바로 확정됩니다. 마지막 선택 후 첫 수입을 받고, 파워 수입 순서를 고른 뒤 **수입 완료 · 1라운드 시작**을 누르면 원래 선 플레이어의 행동 차례가 시작됩니다. 행성을 선택해 비용을 확인하고 **광산 건설**을 누르세요. 기술·연구·상대 파워 충전 등 후속 선택을 마친 뒤 자유 행동을 하고 **턴 종료**를 누르세요. 연구·공용 행동·패스는 맵 위 메뉴에서 선택합니다. 전원 패스하면 다음 라운드 수입·가이아 단계로 진행합니다.

배치 중 맵과 종족은 고정됩니다. **접속 종료** 후 새 방을 만들면 새로운 게임을 시작할 수 있습니다. 방 생성·참가 중에는 맵을 표시하지 않으며, 방장이 게임을 시작할 때 생성합니다. 좌표 표시는 항상 켜져 있으며 칸을 선택하면 상세 팝업에서 좌표를 확인할 수 있습니다. **상단 Game State 저장**은 맵·함대 위치·건물·종족·자원·수입·연구·점수·부스터·행동 사용 기록과 후속 입력을 포함한 전체 게임 JSON을 다운로드합니다. [저장 형식과 AI 분석용 데이터](docs/game-state-export.md)를 참고하세요.

Eclipse를 포함한 필수 타일 이미지가 모두 연결되어 있습니다. 섹터 PNG는 `assets/sector_tiles/`에 있으며 PDF는 루트에 유지했습니다.

## 검증

```sh
npm test                  # 엔진·방 권한·HTTP 처리·팝업 위치 테스트
npm run test:render       # 6가지 조합 맵·셋업·부스터·수입·건설 정적 렌더 검사
npm run build             # 타입 검사 + 프로덕션 빌드
npx playwright install chromium
npm run test:browser      # Vite를 4173 포트로 자동 실행·종료
```

기존 Chrome을 사용하려면 `GAIA_BROWSER_CHANNEL=chrome npm run test:browser`를 실행합니다.

**실제 결과:** 엔진·팝업 위치 252개 테스트, 맵·셋업·건설 및 셋업 전후 플레이 화면 정적 렌더, 타입 검사와 빌드 통과. 기존 맵 회귀 테스트에 더해 6가지 조합 각각 30개 시드의 종족 배정부터 시작 구조물 배치 완료까지 확인했습니다. 기존 본판 2인 JSON 호환성도 유지합니다.

**브라우저 검증은 미완료입니다.** 현재 실행 환경은 로컬 서버 포트 열기를 `EPERM`으로 차단합니다. Chrome도 `SIGABRT`로 종료됐고 Chromium 다운로드는 DNS 제한으로 실패했습니다. 브라우저 테스트는 위 명령으로 실행 가능하게 준비했으며 성공 시 `test-results/`에 JSON과 스크린샷을 저장합니다.

## 구조와 근거

- `src/map/state.ts`: UI 독립 MapState, 생성·검증·JSON 저장/복원
- `src/map/layouts.ts`: 모드·인원별 배치 형태와 규칙
- `src/map/catalog.ts`, `hex.ts`: 실제 타일의 칸 데이터와 axial 좌표 변환
- `src/MapBoard.tsx`: 전달받은 MapState의 SVG 표시
- `src/game/factions.ts`, `setup.ts`: 랜덤 종족 배정, 시작 배치 순서·합법 칸·액션·GameState
- `src/game/build-mine.ts`, `terraforming.ts`, `resources.ts`, `power.ts`: 광산 건설의 공통 검증, 비용, 시작 자원, 파워 응답
- `src/game/boosters.ts`, `round.ts`, `actions.ts`: 부스터 데이터, 라운드 수입·가이아·합법 행동·실행
- `src/game/main-state.ts`, `main-actions.ts`, `effects.ts`, `federation.ts`: 메인 액션·후속 선택·연방·연구·점수·확장 상태
- `src/MainControls.tsx`: 메인 액션·비용·후속 선택·패스 UI
- `src/RoundControls.tsx`: 부스터 이미지 선택·소유 표시·수입 비교
- `src/BuildControls.tsx`, `src/App.tsx`: 설정, 배치, 건설 미리보기·실행, 파워 응답, 맵 다운로드

생성 API는 `generateMap({ rulesMode, playerCount, seed })`이며 같은 구현 버전에서 동일 입력은 동일 배치를 만듭니다. 새 JSON은 schemaVersion 2, 기존 schemaVersion 1 본판 2인 JSON도 읽을 수 있습니다. 복원 시 랜덤 생성은 하지 않습니다.

룰북 근거는 **본판 4·19쪽**, **잃어버린 함대 4–6쪽**입니다. 구성, 인접 규칙 해석, 자산 확인 및 세부 검증은 [마일스톤 02 기록](docs/02-map-setup-modes-notes.md)에 정리했습니다. [마일스톤 01 기록](docs/01-map-setup-notes.md)은 초기 구현 당시의 기록입니다.

메인 액션, 패스 후 라운드 진행, 6라운드 종료를 지원합니다. 온라인 방과 기준선 AI 대국, 테스트 상태의 전체 게임 JSON 불러오기를 제공합니다. AI 학습은 아직 구현하지 않았습니다. 운영 화면에 테스트 자원을 추가하지 않습니다. 메인 액션의 API, 규칙 근거와 당시 검증 범위는 [마일스톤 09 기록](docs/09-main-actions-notes.md)을 참고하세요.

종족과 시작 구조물의 룰북 근거는 본판 **19–21쪽**, 확장 **7·8·13·16쪽**입니다. [마일스톤 03 구현·검증 기록](docs/03-faction-assignment-notes.md)에 API, 순서와 배정 제한, 완료 가능성 검사, 미검증 항목을 정리했습니다.

광산 건설의 룰북 페이지, API, 시작 자원 출처와 미검증 항목은 [마일스톤 04 구현·검증 기록](docs/04-build-mine-notes.md)에 정리했습니다. 현재 시작값과 첫 수입은 규칙 문서의 18종족 사용자 확인 값을 따릅니다.

마일스톤 05에서는 데스크톱 보드를 최대 900px·65dvh로 제한하고 셋업 확정 뒤 설정 전용 요소를 제거했습니다. 칸 선택 시 데스크톱 팝오버 또는 모바일 하단 패널에서 정보·비용을 확인하고 행동합니다. [화면 변경과 검증 기록](docs/05-gameplay-ui-notes.md)에 준비한 화면 크기와 브라우저 미검증 항목을 정리했습니다.

## 이미지 자산

게임 구성품 이미지는 [assets/README.md](assets/README.md)의 분류를 따른다. 섹터 PNG는 `assets/sector_tiles/`에 있으며, [전체 이동 목록](assets/catalog.json)에서 이전 경로와 현재 경로를 확인할 수 있다.

마일스톤 07의 부스터 이미지 ID 연결, 첫 수입·파워 처리, 규칙 근거와 검증 범위는 [구현 기록](docs/07-round-one-start-notes.md)을 참고하세요.

마일스톤 08에서 차례 표시를 플레이어 영역으로 통합하고 보유 자원/수입·파워 구역 표시를 개선했습니다. 부스터는 설명 문구 없이 이미지로 선택합니다. [화면 정리와 검증 결과](docs/08-game-ui-cleanup-notes.md)를 참고하세요.

마일스톤 10 점수 타일 셋업·화면·누락 자산·검증 결과: [개발 기록](docs/10-scoring-tile-setup-notes.md).

승리 우선 자가 학습은 [ai:learn 실행·중단·재개 안내](docs/ai-learning.md)를 참고하세요. 기존 `ai:self-play` 수집 명령과 구분하며, 사람 기보 없이 모델을 반복 갱신합니다.

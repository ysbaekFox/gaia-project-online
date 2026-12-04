# AI 자가 대국 명령어 사용법

**2026-12-03 v26 전개 개선:** 중단된 경로를 이어서 계산하며 다음 라운드 도달을 우선한다. 상대 연방·고급 기술 선점은 실제 엔진으로 처리한다. 기존 실행을 중단한 뒤 같은 v26 경로로 재개할 수 있다. [검증·재개 방법](ai-frontier-rollouts.md).

**2026-12-03 v26:** 연방 완성 예산·공급과 후반 QIC의 기술/득점 기회를 탐색·학습에 반영했다. 라운드 미션 득점을 강제하지 않는다. 새 실험 경로와 [실행·재개·검증](ai-scoring-conversion.md)을 사용한다. 이전 버전은 자동 전환하지 않는다.

**2026-12-03 v25:** 고급 기술의 향후 패스 점수와 획득 준비를 탐색·모델 학습 표적에 연결했다. 새 실험 경로를 사용하며 기존 v24 재개와 혼합하지 않는다. [변경·검증·명령](ai-technology-return.md).

**2026-12-02 v24 계산 개선:** 후보 정렬·후속 평가 중복·최소 위성 재검증을 줄이고, 시간 초과 전에 위성 연방과 토큰 선택까지 완료한 예비 명령을 확보한다. 기존 v24 모델로 재개할 수 있다. [검증과 재개 명령](ai-search-efficiency.md).

**2026-12-02 v24 갱신:** 모델 미지정 새 방·새 학습의 기본은 `expert-strategy-v24`이다. 여러 독립 연방 준비와 시작 광산 합침 감점, 실제 보상의 건설·고급 기술 활용에 따른 상쇄를 추가했다. 기존 방·모델·재개 버전은 유지한다. [평가·검증·새 실행 명령](ai-multi-federation-planning.md).

**2026-12-02 연방 후보 검증 수정:** 자유 행동 이후에도 불법인 연방 제안을 계획에서 제외한다. 규칙은 유지하며 기존 모델 삭제는 필요 없다. 재시작·재개 시 실패했던 대국은 자동 재시도하지 않는다. [원인·검증](ai-search-deadlines.md).

**2026-12-01 시간 제한 처리 보완:** 깊은 탐색 전에 합법적인 완료 명령을 확보하고 예산 종료 시 반환한다. 예비 선택에 가짜 방문 분포를 만들지 않으며, 사용 비율과 단계별 시간을 기록한다. [동작·검증·새 학습 명령](ai-search-deadlines.md).

**2026-12-01 갱신:** 모델 미지정 새 방·새 학습의 기본 전략은 `expert-strategy-v23`이다. [연방 건물 분산·업그레이드 기회비용](ai-federation-balance.md)을 추가하고 v22 확장 경로 평가를 유지한다. 기본 60초·1,024회·깊이 12이며 기존 방·모델·재개 실행은 자동 전환하지 않는다.

2026-11-28 사람 대국 학습 추가: [직접 대국 안내](ai-human-games.md)에 새 학습 → `ai:play` → 기록 반영 명령을 정리했다. `ai:learn --human-source .local/human-games --human-fraction 0.2`로 완료한 사람 선택을 혼합한다. `npm run ai:play -- --learning <학습 폴더> --device mps`는 서버 시작 시점의 최신 모델과 해당 고정 셋업을 사용한다. 화면 접속 전 `npm run build`가 필요하다. 기록 수집만으로 모델이 즉시 변경되지는 않는다.

2026-11-28 후속 합의: **현재 `ai:learn`은 수집·평가 모두 같은 세대 모델을 전 좌석에 배치한다.** 과거 세대 상대를 섞지 않는다. [동일 세대 방식·재개 조건](ai-learning.md)과 [새 v2 GPU 명령](ai-planning-v2.md#새-gpu-학습-명령)을 따른다. 과거 혼합 상대 실행은 `--resume` 대신 새 출력 경로에서 시작한다.

2026-11-28: 저득점 진단을 보완한 **`expert-strategy-v2`**는 [계획 전개 v2 문서](ai-planning-v2.md)의 새 실행 명령을 사용한다. 전략 기본값은 v1이다. 같은 세대 방식의 `--resume`은 저장된 전략을 유지한다. v1 모델·방문 분포를 v2에 자동 혼합하지 않는다.

## 이전 실행 예시: 기존 학습 초기화 (2026-11-28)

사용자 요청으로 기존 로컬 학습 모델·체크포인트·자가 대국 기록·파생 데이터셋을 삭제했다. 아래 명령은 과거 가중치를 불러오지 않고, 중복 계산 개선이 적용된 코드와 `structured-state-v2`로 새 고정 셋업 학습을 시작한다. 문서에 남아 있는 이전 실행 경로는 과거 예시이며 삭제한 실행은 `--resume`으로 재개할 수 없다.

```sh
npm run ai:learn -- \
  --out .local/ai-learning/fixed-gpu-01 \
  --seed fixed-training-01 --fixed-setup-seed fixed-board-01 \
  --mode lost-fleet --players 4 \
  --encoder-version structured-state-v2 --device mps \
  --games 16 --concurrency 8 --cycles 5 --max-minutes 1200
```

현재 코드로 새 경로에 실행하면 세대당 학습 대국 16판과 같은 세대 평가를 진행한다. 5세대 완료 또는 20시간 제한에 도달하면 종료한다. MPS 장치 검사가 성공한 로컬 터미널에서 실행한다. 전체 학습의 MPS 실행은 아직 검증하지 않았으며 게임 엔진과 탐색은 CPU에서 수행한다. 기존에 합의한 전략 초기화와 보상 설계는 유지한다.

2026-11-27: 새 `ai:learn`의 기본 입력은 **`structured-state-v2`**, 판당 기본 표본은 **64개**다. 기존 실행 재개는 저장된 v1 설정을 유지한다. [전처리·재인코딩·새 고정 셋업 실행](ai-preprocessing.md)을 참고한다.

한 셋업을 반복해서 학습하려면 [고정 셋업 실행 명령](ai-fixed-setup.md)의 `--fixed-setup-seed`를 사용한다. 일반 `--seed`만 고정하면 세대마다 셋업이 달라진다.

현재 구현의 명령어·기본값 기준이다. 개발 계획과 검증 범위는 [마일스톤 11](milestones/11-ai-players-and-self-play.md), 브라우저 참가 방법은 [멀티플레이어 안내](multiplayer.md)를 참고한다.

**현재 지속 학습은 `ai:learn`의 [숙련자 정책 초기화](ai-expert-strategy.md)를 사용한다.** 종료 보상은 [11G](ai-economy-learning.md)를 유지한다. 자가 대국·가중치 갱신·다음 세대 반영과 중단/재개를 연결하며, 학습 모델과 사용자 대국용 모델을 분리한다.

2026-11-25에 합의한 [150점 목표·수입/자원 중간 평가](ai-reward-plan.md)의 첫 구현은 `win-score-economy-v1`이다. [20시간 실행과 재개 명령](ai-economy-learning.md#새-실행과-재개)을 따른다. 구형 실행의 `--resume`은 구형 목표를 유지하며 새 보상은 새 출력 경로에서 시작한다.

**`ai:self-play`는 고정 정책으로 데이터를 수집하며 자동 학습하지 않는다.** 수집한 기록을 재분석하고 행동·가치 모델을 학습한 뒤 기존 정책과 비교하려면 [탐색·학습·평가 반복](ai-improvement.md)의 `npm run ai:improve`를 사용한다. 첫 8판 비교는 자동 채택용 표본이 아니다.

## 실행 준비

저장소 루트에서 실행한다. Node.js 22.18 이상이 필요하며, Qdrant를 사용할 때는 Python 3도 필요하다. 아래 환경 변수 예시는 macOS/Linux의 zsh/bash 문법이다.

```sh
cd /Users/yunsikbaek/git/gaia-project-online
npm install
```

자가 대국 CLI는 기존 방·게임 엔진으로 실행한다. 브라우저, 별도 서버 실행, `npm run build`는 필요하지 않다. 활성 경험 데이터셋이 없어도 MCTS로 대국할 수 있다.

CPU 실행은 작업자 풀을 재사용하며 동일 상태의 반복 계산을 줄인다. GPU는 아래 **7번의 선택적 가치 모델**을 지정했을 때 학습·추론에 사용한다. 단순히 `--concurrency`를 늘려도 GPU가 켜지지는 않는다.

## 1. 자가 대국 실행

확장 4인 게임 4판을 최대 4개 방에서 동시에 진행한다.

```sh
npm run ai:self-play -- --games 4 --concurrency 4 --mode lost-fleet --players 4 --seed pilot-01 --out .local/self-play/pilot-01
```

`--games`는 총 판수, `--concurrency`는 동시에 계산할 AI 작업자 수다. 각 방 안에서는 차례대로 처리하며, 방이 끝나면 다음 방을 시작한다. npm 뒤의 `--`는 이후 옵션을 프로그램에 전달하기 위한 구분자다.

동시 실행 상한은 32개다(CLI·서버·작업자 풀 공통). 기본값은 배치 4개/서버 2개를 유지한다. 현재 확인한 M4는 CPU 10코어이므로 8개와 10개를 먼저 비교할 수 있다. 16·32개 설정도 허용하지만 CPU 계산이 중심이라 작업자가 많다고 처리량이 비례해 증가하지 않는다. CPU 경합으로 판단 시간이 늘어나면 기존 시간 제한에 도달할 수도 있다. 비교할 때는 총 판수·시드·탐색 예산을 같게 하고 동시 실행 수와 출력 경로만 바꾼다. 예를 들어 40판을 각각 `--concurrency 8`, `--concurrency 10`으로 순차 실행하고 보고서의 `completedGamesPerHour`, `failed`, `p95WorkerMs`를 비교한다.

10개 동시 실행을 시작하는 명령(기본 탐색 예산):

```sh
npm run ai:self-play -- --games 10 --concurrency 10 --mode lost-fleet --players 4 --seed pilot-03 --out .local/self-play/pilot-03-c10
```

결과 경로를 자동으로 새로 만들려면 `--out`을 생략한다. 아래 명령은 반복 실행해도 실행 시각별 경로를 사용한다.

```sh
npm run ai:self-play -- --games 4 --concurrency 4
```

100판을 4개 방씩 실행하려면:

```sh
npm run ai:self-play -- --games 100 --concurrency 4 --mode lost-fleet --players 4 --seed train-100-01 --out .local/self-play/train-100-01
```

여러 날 실행할 때는 최대 **100,000판**까지 지정할 수 있다. 예를 들어 10,000판을 10개 방씩 실행하고 30초마다 진행 상황을 출력하려면:

```sh
npm run ai:self-play -- --games 10000 --concurrency 10 --mode lost-fleet --players 4 --seed train-10000-01 --progress-seconds 30 --out .local/self-play/train-10000-01
```

다음 묶음에는 시드와 출력 경로를 바꾼다. 진행 로그만으로 배치를 자동 재개하지는 않는다.

빠른 기능 확인용으로 본판 2인 2판을 작은 탐색 예산으로 실행하려면:

```sh
npm run ai:self-play -- --games 2 --concurrency 2 --mode base --players 2 --iterations 4 --depth 3 --branching 3 --rollout 1 --candidates 16 --seed smoke-01 --out .local/self-play/smoke-01
```

작은 예산은 기능 확인용이다. 기본 예산의 속도나 AI 실력과 같다고 해석하지 않는다. `--out` 경로에 이미 `config.json`이 있으면 덮어쓰지 않고 실패하므로, 다시 실행할 때는 새 경로를 쓰거나 `--out`을 생략한다.

### 옵션

아래 탐색 기본값은 모델을 지정하지 않은 새 `expert-strategy-v15` 실행 기준이다. `GAIA_AI_STRATEGY=none` 이면 과거 기본값(24회·깊이 6·분기 8·rollout 2·후보 40)을 유지한다. 기존 모델은 해당 전략의 예산을 사용하며, 이미 시작한 방은 생성 시 고정한 설정을 사용한다.

| 옵션 | 기본값 | 범위·의미 |
|---|---|---|
| `--games` | `4` | 전체 판수, 1~100,000 |
| `--concurrency` | `4` | 동시에 계산할 작업자 수, 1~32 |
| `--mode` | `lost-fleet` | `base` 본판 / `lost-fleet` 확장 |
| `--players` | `4` | 2, 3, 4인 |
| `--seed` | 실행 시각 기반 | 셋업·방 시드의 기준 문자열. 각 판에 번호를 붙인다. |
| `--out` | `.local/self-play/<실행시각>` | 결과 디렉토리 |
| `--iterations` | `1024` | MCTS 반복 상한, 1~4,096 |
| `--depth` | `12` | 트리 내 완료 턴 깊이, 1~32. 라운드 수가 아님 |
| `--timeout-ms` | `60000` | 판단 시간 상한, MCTS 1,000~120,000ms |
| `--branching` | `12` | 노드별 남길 후보 수, 1~64 |
| `--rollout` | `0` | 기존 짧은 표본 수순 길이, 0~8. v15의 라운드 전개는 별도로 실행 |
| `--candidates` | `80` | 후보 생성 한도, 1~1,000. `baseline-v2`에서는 기본 160. |
| `--evaluation` | 지정 안 함 | 값 없이 붙이는 평가 전용 플래그 |
| `--progress-seconds` | `30` | 주기적인 진행 로그 간격(초), 1~3,600. `0`은 주기 출력만 끄며 시작·판별 완료/실패·종료 로그는 유지 |

탐색 예산 옵션은 MCTS 정책에 적용한다. v15 판단 시간은 기본 60초이며 `--timeout-ms 120000`까지 지정할 수 있다. 진행 로그의 다음 행동/+2R 비율과 경로 시간 제한 건수도 확인한다. 같은 시드로 비교할 때는 정책·데이터셋·인원·모드·탐색 예산도 같게 맞춘다. 시간 제한에 걸려 탐색 횟수가 달라지면 같은 시드라도 선택이 달라질 수 있다.

새 자가 대국은 후보 일부를 무작위로 추가하고 방문 횟수에 따른 확률로 실행 행동을 선택한다. 선택 온도는 1~3라운드 1, 4~6라운드 0.25다. 시드·확률·탐색 결과는 대국 기록에 남는다.

### 결과 확인과 중단

시작 시와 기본 30초마다 터미널에 처리 판수/목표·퍼센트·완료/실패·진행/대기·라운드별 방 수·경과 시간·성공 판수/시간·예상 남은 시간·판단 횟수/평균 시간을 표시한다. 첫 판이 끝나기 전에는 남은 시간이 `계산 중`이다. 이후 ETA는 시작부터 현재까지 **완료+실패로 처리된 판수**의 평균 처리량으로 계산하므로 초반·컴퓨터 부하·대국 길이에 따라 변동한다. 성공 판수/시간에는 실패를 포함하지 않는다. 라운드는 각 방의 현재 상태이며 전체 진행률은 라운드가 아닌 처리 판수 기준이다.

한 판 완료/실패 때도 즉시 출력하고 실패 사유를 남긴다. 종료 시 터미널에는 요약과 보고서 경로를 출력하며, 판별 상세 결과는 `report.json`에 보존한다. 대량 실행 결과 전체를 터미널에 나열하지 않는다.

다른 터미널에서도 확인할 수 있다:

```sh
tail -f .local/self-play/train-10000-01/progress.jsonl
cat .local/self-play/train-10000-01/progress.json
```

`progress.jsonl`은 이벤트별 JSON 한 줄 로그, `progress.json`은 최신 상태 스냅샷이다. 프로세스가 중단되면 갱신도 멈추므로 `timestamp`를 함께 확인한다. 로그에는 GameState 전체를 중복 기록하지 않는다.

```sh
cat .local/self-play/pilot-01/report.json
```

| 결과 파일 | 내용 |
|---|---|
| `config.json` | 이번 실행의 옵션과 고정 AI 설정 |
| `progress.jsonl` | 시작·주기적 진행·각 판 완료/실패·배치 종료/오류 이벤트 누적 로그 |
| `progress.json` | 가장 최근 진행 이벤트. 완료/실패/진행/대기 수, 라운드, 경과 시간, 처리 속도, ETA |
| `<방ID>.room.json` | 진행 중에도 갱신하는 현재 방·초기 상태·확정 요청 기록 |
| `<방ID>.record.json` | 완료 후 재현 검증한 대국 기록과 종료 상태 |
| `states/<파일ID>.states.jsonl.gz` | 완료 후 일괄 저장한 초기·모든 요청 뒤·종료 상태 |
| `states/<파일ID>.json` | 상태 수·요청 수·최종 결과·파일 SHA-256 |
| `report.json` | 전체 배치 종료 후 완주/실패·시간·승점·행동 종류 등 |

보고서의 `completed`/`failed`로 완주 여부를, `wallMs`로 전체 실행 시간을, `peakWorkers`로 실제 최대 동시 작업자 수를 확인한다. `meanWorkerMs`/`p95WorkerMs`는 작업자 응답 시간, `retrievalEnabled`는 데이터셋 설정 여부다. 실제 검색 성공 여부는 대국 결정 기록의 `analysis.search.retrieval`에서 확인한다.

장기 실행에서는 개별 판단 시간 배열 대신 1ms 단위 히스토그램을 누적한다. 평균은 원래 측정값, p95는 해당 분위수의 밀리초 올림값(오차 1ms 미만)이다. 기존 대국 기록과 모든 도달 상태의 종료 시 일괄 저장은 유지한다.

터미널에서 `Ctrl+C`로 배치를 중단할 수 있다. 이미 저장한 방·완료 기록은 남지만 배치 자동 재개 기능은 없고, 전체 종료 전에는 `report.json`이 없을 수 있다. 배치 실행은 브라우저 관전 방으로 자동 연결되지 않는다. 관전·일시정지·재접속이 필요하면 3번의 서버 방을 사용한다.

## 2. 평가 전용 실행

```sh
npm run ai:self-play -- --games 4 --concurrency 4 --mode lost-fleet --players 4 --seed eval-01 --out .local/self-play/eval-01 --evaluation
```

자가 대국용 후보 무작위화와 최종 확률 선택을 끄고, 기록에 `purpose: evaluation`을 남긴다. 기존 MCTS 내부의 시드 기반 표본 탐색은 유지한다. 이 기록은 `ai:dataset build`에서 거절하므로 경험 집합에 다시 넣지 않는다. 최종 전체 상태 파일은 평가 대국도 저장한다.

이 옵션만으로 이전 정책과의 승률 비교나 좌석·종족 교대가 자동 실행되지는 않는다. 평가에는 훈련과 다른 셋업 시드를 사용하고 비교 정책·데이터셋을 고정한다.

### 저장된 학습 세대의 동일 조건 비교

`ai:learn`의 세대별 평가는 서로 다른 셋업을 사용한다. 추가 학습으로 실제 실력이 좋아졌는지 비교하려면 저장된 모델들을 같은 새 셋업에서 평가한다.

```sh
npm run ai:compare -- \
  --source .local/ai-learning/economy-20h-01 \
  --generations 1,7,14 --setups 2 --concurrency 2 \
  --seed economy-growth-20261126-01 \
  --out .local/ai-arena/economy-growth-20261126-01
```

- 각 세대가 동일한 상대 AI 3명과 대국한다. 세대끼리 직접 맞붙는 방식은 아니다. 상대는 `learningProfile(config, null)`의 고정된 기존 MCTS 정책이다.
- 셋업마다 모델의 좌석을 전부 교대한다. 위 확장 4인 예시는 **3세대 × 2셋업 × 4좌석 = 24판**, 전체 동시 대국은 **3세대 × 모델별 concurrency 2 = 6판**이다.
- 모드·인원·반복·깊이·분기·후보 수·판단 제한 시간은 원본 학습 설정을 사용한다. 학습용 무작위 행동 혼합은 끄고 CPU로 추론한다.
- `--generations`는 완료된 서로 다른 세대 번호 2~8개다. 첫 번호를 점수 차이 비교의 기준으로 사용한다. 기본값은 `1,7,14`, `--setups` 기본값은 2, `--concurrency` 기본값은 모델별 2다.
- 학습·검증·원본 실행의 이전 평가 시드 재사용을 거절한다. 초기 상태·좌석 시드 일치, 실제 지정 모델 호출, 종료 상태 재현, 가중치 보존을 검증한다.
- 중단 후 같은 명령에 `--resume`을 붙이면 이미 완료한 대국을 재사용한다. 실행 중인 경로에 동시에 재개 명령을 실행하지 않는다. 새 비교는 새 `--out`을 사용한다.
- `config.json`은 사전 고정한 비교 조건, `status.json`은 실행 단계, `generation-N/progress.json`은 세대별 진행, `comparison.json`은 모두 완료하고 검증한 비교 결과다. 원본 대국·전체 상태 파일도 남긴다.

독립 표본은 좌석 수가 아니라 **셋업 수**다. 2셋업 비교는 작은 진단 실험이며 승률 향상의 통계적 입증이 아니다. 학습·모델 채택·사용자 대국용 모델 교체는 실행하지 않는다.

## 3. 브라우저에서 관전하거나 AI와 플레이

```sh
npm run build
GAIA_AI_CONCURRENCY=4 npm start
```

`http://localhost:3001`에서 방을 만들고 **AI 4명 자가 대국 · 관전** 또는 **나 + AI 3명**을 선택한다. 명령어는 서버를 켜며 방은 화면에서 직접 생성한다. 여러 자가 대국 방을 만들면 작업자 한도 안에서 함께 진행한다.

관전할 때 AI 행동 사이를 1.8초로 늦추려면:

```sh
GAIA_AI_CONCURRENCY=4 GAIA_AI_SELF_PLAY_DELAY_MS=1800 npm start
```

| 환경 변수 | 기본값 | 적용 범위 |
|---|---|---|
| `GAIA_AI_CONCURRENCY` | `2` | 서버의 동시 AI 작업자 수, 1~32. 배치 CLI는 `--concurrency`를 사용한다. |
| `GAIA_AI_SELF_PLAY_DELAY_MS` | `0` | 서버 자가 대국 행동 사이 대기, 0~60,000ms |
| `GAIA_AI_DELAY_MS` | `1800` | 서버 사람 상대 AI의 대기, 0~60,000ms |
| `GAIA_AI_SELF_PLAY_EXPLORATION` | `1` | `0`이면 새 자가 대국의 추가 확률 탐색 해제. 서버·배치에 적용. |
| `GAIA_AI_STRATEGY` | 모델 미지정 시 `expert-strategy-v1` | `none`은 과거 탐색. 모델 지정 시 해당 모델의 전략을 따르며 불일치는 거절한다. 새 정책은 기존 Qdrant 수치를 사용하지 않는다. |
| `GAIA_AI_POLICY` | `mcts-retrieval-v1` | `baseline-v2`를 지정하면 새 방/배치에 기준선 정책 적용 |
| `ROOM_STORE` | `.local/rooms.json` | 서버의 방 저장 파일. 배치 CLI에는 적용되지 않는다. |

서버의 완료 AI 방은 방 저장 파일 옆 `completed-states/`에 전체 상태를 저장한다. 기본 경로는 `.local/completed-states/`다. 기존 방의 좌석 정책은 서버 재시작으로 바뀌지 않는다. 작업자 수와 대기 시간은 서버 실행 설정이다.

기준선 정책으로 배치를 실행하는 예:

```sh
GAIA_AI_POLICY=baseline-v2 npm run ai:self-play -- --games 2 --concurrency 2 --mode base --players 2
```

기준선에는 MCTS 전용 `--iterations`, `--depth`, `--branching`, `--rollout`을 붙이지 않는다.

## 4. 모든 중간 상태 저장·열람

새 서버/배치 대국은 **종료 시 자동 저장**하므로 따로 실행할 필요가 없다. 진행 중에는 기존 방 기록을 보존하고 별도 전체 상태 파일을 매 행동마다 쓰지 않는다.

과거 완료 기록을 변환하거나 다른 경로에 저장하려면:

```sh
npm run ai:states -- .local/self-play/pilot-01/*.record.json --out .local/self-play/pilot-01/states
```

입력은 완료 대국의 `*.record.json` 또는 화면의 **대국 기록 저장**으로 받은 완료 기록이다. **Game State 저장**의 단일 스냅샷, `*.room.json`, 상태 manifest, 압축 상태 파일은 이 명령의 입력이 아니다. 동일한 완료 기록을 다시 변환하면 기존 파일의 무결성을 확인한다.

압축 파일은 첫 줄에 대국 정보·최종 결과, 이후 각 줄에 순서대로 전체 GameState가 있다. 초기 상태가 0번이며 **상태 수 = 원본 요청 수 + 1**이다. 한 번에 확정한 여러 요청의 중간 상태도 포함한다.

아래 `파일ID`를 해당 `states/` 디렉토리에 있는 실제 파일명으로 바꾸면 원문을 볼 수 있다.

```sh
gzip -dc '.local/self-play/pilot-01/states/파일ID.states.jsonl.gz' | less
```

## 5. 완료 기록을 경험 데이터셋으로 만들기

배치에서 완료한 기록을 변환한다. 이 단계는 Qdrant 설치 없이 실행할 수 있다.

```sh
npm run ai:dataset -- build .local/self-play/pilot-01/*.record.json
npm run ai:dataset -- list
```

서버 방 저장 파일에서 완료 대국을 모으려면:

```sh
npm run ai:dataset -- build --rooms .local/rooms.json
```

`--rooms`를 사용하면 미완료 방은 제외한다. 개별 파일로 미완료 기록을 입력하거나 평가 전용 기록을 포함하면 거절한다. 완료 기록이 하나도 없으면 생성하지 않는다. 셸의 `*.record.json`도 파일이 생긴 뒤 사용한다.

출력의 `version`이 데이터셋 ID다. `.local/ai/records/`에 원본을, `.local/ai/datasets/<version>/`에 manifest와 상태별 벡터를 저장한다. 여러 배치를 합치려면 원하는 모든 기록을 같은 `build` 호출에 넘긴다. 이전 데이터셋에 자동 누적되는 방식이 아니다.

```sh
npm run ai:dataset -- build .local/self-play/pilot-01/*.record.json .local/self-play/train-100-01/*.record.json
```

데이터셋은 각 원본 요청 **이전 상태**를 벡터로 만든다. 최종 상태까지 보관하는 4번의 전체 상태 파일과 개수가 다르며, `states/*.json`이나 `*.states.jsonl.gz`를 `build`에 넣지 않는다.

## 6. Qdrant 적재·검증·활성화

```sh
npm run ai:qdrant:install
```

설치 명령은 `python3`로 `requirements-ai.txt`를 읽어 `.local/ai-python/`에 설치한다. 다음 변수의 문자열을 5번에서 출력된 **64자리 version 값**으로 교체한 뒤 실행한다.

```sh
GAIA_DATASET_VERSION='여기에_64자리_version_값'
npm run ai:dataset -- index "$GAIA_DATASET_VERSION"
npm run ai:qdrant:check -- "$GAIA_DATASET_VERSION"
```

실제 적재·재열기·검색 필터·MCTS 반영 검사를 통과하면 활성화한다. 활성화 명령은 같은 버전을 다시 적재·검증한 후 활성 포인터를 저장한다.

```sh
npm run ai:dataset -- index "$GAIA_DATASET_VERSION" --activate
```

서버를 사용 중이면 재시작한 뒤 **새 방**을 만든다. 배치는 새 명령 실행부터 활성 데이터셋을 읽는다. 이미 진행 중인 방/배치의 데이터셋은 바뀌지 않는다.

| 환경 변수 | 기본값 | 의미 |
|---|---|---|
| `GAIA_AI_STORE` | `.local/ai` | 원본·벡터·활성 포인터·로컬 Qdrant 경로의 루트 |
| `GAIA_AI_PYTHON` | `python3` | Qdrant 연결에 사용할 Python 실행 파일. 설치 명령의 `python3`는 바꾸지 않는다. |
| `GAIA_QDRANT_URL` | 미지정 | 미지정이면 로컬 디스크 모드, 지정하면 해당 Qdrant 서버 사용 |
| `GAIA_QDRANT_API_KEY` | 미지정 | 서버 연결에 필요한 경우의 API 키 |

사용할 저장 루트나 서버 주소를 바꾸면 적재·검사·활성화·게임 실행에 같은 설정을 적용한다. `GAIA_AI_STORE`는 배치 `--out`, 서버 `ROOM_STORE`, Python 설치 경로를 바꾸지 않는다.

자가 대국 실행만으로 새 기록의 데이터셋 생성·적재·활성화가 자동으로 이어지지는 않는다. Qdrant가 활성화되기 전에는 검색 없이 MCTS를 사용한다. 활성 데이터셋의 검색이 실패하면 기준선 대체와 원인을 기록한다. 저장소의 이전 검증에서는 PyPI DNS 제한으로 실제 Qdrant 검증을 완료하지 못했으므로 위 검사의 성공을 확인해야 한다.

## 7. Apple GPU로 가치 모델 학습·사용

게임 규칙·후보 생성·MCTS 트리 진행은 CPU에서 실행한다. GPU 선택 경로는 기존 경험 데이터로 **각 플레이어의 남은 최종 승점**을 예측하는 작은 신경망을 학습하고, MCTS의 상태 평가에 사용한다. 기존 수동 평가 AI는 모델을 지정하지 않으면 그대로 유지된다. GPU 모델이 더 빠르거나 더 강하다는 검증은 아직 없으며 CPU 최적화와 구분한다.

먼저 장치 연결을 검사한다. 기본 장치는 Apple `mps`다.

```sh
npm run ai:gpu:check
```

PyTorch가 설치되어 있지 않으면 다음 명령을 먼저 실행한다. GPU 설치와 연결 모두 `GAIA_AI_PYTHON`으로 선택한 Python이 같은 라이브러리를 읽는지 확인한다. 설치 스크립트 자체는 `python3`를 사용한다.

```sh
npm run ai:gpu:install
```

현재 검증 환경의 PyTorch는 MPS 기능을 포함하지만 `mpsAvailable: false`였고 실제 GPU 계산 시도가 실패했다. 사용자의 터미널에서도 검사에 실패하면 GPU 실행이 가능한 상태가 아니다. **GPU 요청을 CPU로 몰래 대체하지 않는다.** 연결·학습 검사용 CPU 실행은 명시적으로 선택한다.

```sh
npm run ai:gpu:check -- --device cpu
```

5번에서 완료 기록으로 만든 데이터셋 version을 지정해 학습한다. Qdrant 적재/활성화는 이 모델 학습의 필수 조건이 아니다.

```sh
GAIA_DATASET_VERSION='여기에_64자리_데이터셋_version'
npm run ai:value:train -- "$GAIA_DATASET_VERSION" --device mps --epochs 20 --batch-size 128 --seed 1
```

| 학습 옵션 | 기본값 | 의미 |
|---|---|---|
| 첫 번째 인수 | 필수 | `ai:dataset build`가 출력한 데이터셋 version |
| `--device` | `mps` | `mps` Apple GPU / `cuda` NVIDIA GPU / `cpu` 명시적 CPU 검사 |
| `--epochs` | `20` | 학습 분할을 반복할 횟수, 1~1,000 |
| `--batch-size` | `128` | 한 번에 학습할 상태 수, 1~8,192 |
| `--seed` | `1` | 정수 학습 난수 시드 |

학습/평가 분할이 각각 있어야 실행한다. 학습에는 `train`만 사용하며 `evaluation`은 오차 계산에만 사용한다. 특징 행렬은 임시 파일에 메모리 매핑하고 GPU에는 미니배치만 올린다. 결과는 `GAIA_AI_STORE` 아래 `models/<모델version>/model.pt`와 `manifest.json`으로 저장한다. 출력에 실제 장치와 학습/평가 RMSE·MAE(승점 단위)를 남기며 자동 활성화하지 않는다. 동일 모델 경로를 덮어쓰지 않는다.

출력된 **모델 version**을 다음처럼 지정한다. 데이터셋 version과 다른 값이다.

```sh
GAIA_MODEL_VERSION='여기에_64자리_모델_version'
GAIA_AI_VALUE_MODEL="$GAIA_MODEL_VERSION" GAIA_AI_DEVICE=mps npm run ai:self-play -- --games 4 --concurrency 4 --mode lost-fleet --players 4
```

브라우저의 새 AI 방에도 적용하려면:

```sh
GAIA_AI_VALUE_MODEL="$GAIA_MODEL_VERSION" GAIA_AI_DEVICE=mps GAIA_AI_CONCURRENCY=4 npm start
```

모델 version은 새 방/배치를 시작할 때 고정한다. 진행 중 방의 정책을 바꾸지 않는다. 배치 시작 시 모델·장치 연결을 검사하며, 실패하면 1,000판을 모두 실패시키며 진행하지 않고 시작 단계에서 중단한다.

작업자 풀 하나에 Python 평가 프로세스 하나를 유지한다. 여러 방에서 같은 시기에 요청한 예측은 모아서 처리한다. 보고서 `valueBackend`의 `device`, `batches`, `positions`와 결정의 `analysis.search.valueModel`로 실제 장치·호출 여부를 확인한다. 기본 모델 미지정 실행에는 이 프로세스를 띄우지 않는다. `GAIA_AI_VALUE_MODEL`을 `baseline-v2`와 함께 지정하지 않는다(기준선 정책은 모델 평가를 사용하지 않는다).

MCTS의 비종료 상태 평가에 수동 평가 75%와 모델의 현재 승점 + 예측 잔여 승점 25%를 섞는다. 종료 상태는 실제 최종 승점을 사용한다. Qdrant도 켜져 있으면 그 뒤 기존 검색 경험 혼합을 적용한다. 이 비율은 초기 평가 설정이며 미확정 승리/순위 보상식을 적용한 것이 아니다. 약한 대국 기록을 학습한 모델을 숙련자 AI로 간주하지 않는다.

연결 근거: [PyTorch MPS 공식 문서](https://docs.pytorch.org/docs/stable/notes/mps.html), [state_dict 저장·복원](https://docs.pytorch.org/tutorials/beginner/saving_loading_models.html). 실제 이 저장소에서는 PyTorch 2.12.0의 CPU 학습·추론·게임 요청 재현을 검사했고, MPS 실행 성공은 확인하지 못했다.

Python 학습·추론 연결과 데이터 검사는 `npm run test:ai:value`로 실행한다(PyTorch 필요). 일반 게임/AI 테스트는 기존 `npm test`를 사용하며 모델을 지정하지 않은 자가 대국에는 Python이 필요하지 않다.

## 자주 만나는 메시지

| 메시지·상황 | 확인할 내용 |
|---|---|
| `EEXIST` / 기존 결과 경로 | `--out`을 생략하거나 새 경로를 사용한다. |
| `No module named 'qdrant_client'` | 의존성 설치 성공 여부와 실행 Python을 확인한다. |
| `잘못된 데이터셋 버전` | `list` 결과의 64자리 version을 사용했는지 확인한다. |
| 평가 전용 기록 적재 거절 | `--evaluation` 기록은 훈련 데이터셋에서 제외한다. |
| `report.json`이 없음 | 전체 배치가 아직 끝나지 않았거나 중단됐을 수 있다. 터미널 오류와 `*.room.json`을 확인한다. |
| 배치 종료 코드 `1` | 실행 오류 또는 실패한 방이 있다. 보고서가 있으면 `failed`와 `results[].failure`를 확인한다. |

CLI에는 현재 `--help`나 `--resume` 옵션이 없다. 지원 옵션과 재개 범위는 위 설명을 따른다.

## 중복 계산 개선 확인

기존 학습은 같은 설정으로 재개하면 최적화된 코드가 적용된다. CPU/GPU 신경망 측정 명령과 실제 가속 범위는 [AI 성능 검증](ai-performance.md)을 참고한다. GPU 모델 계산 배속을 전체 대국 배속으로 간주하지 않는다.

# 항해 준비와 연구 목적지 · expert-strategy-v4

현재 새 실행의 기본값은 [파워 순환 v8](ai-power-circulation.md)다. 아래 적용 설명은 v4 도입 시점 기록이며, 기존 v4 모델과 명시 실행은 유지한다.

2026-11-29 사용자 지침: 초반 연구는 경제·과학 수입에 치우치지 않고 항해 확보와 고급 기술을 의식해야 한다. 다른 트랙을 먼저 올릴 때에도 이후 항해 수단을 고려한다. 하이브·발타크는 항해 트랙 투자 없이 운영하는 주요 예외이고, 발타크도 항해 +1 기술을 선호한다. [숙련자 초기 정책 7](ai-strategy-policy.md)에 보존했다.

## 원인과 반영

V3는 미래 수입을 상태 가치에 반영하지만, 항해가 부족한 상태에서 다른 연구를 반복하는 비용은 명시적으로 반영하지 않았다. V4는 V3의 공용 행동 경쟁·광산 보정·후속 전개를 유지하고 연구의 목적지를 함께 비교한다. 아래 계수는 실험용 구현 값이며 확정된 숙련자 순위나 게임 승점이 아니다.

- **지속 항해:** 엔진의 항해 레벨별 거리와 덮이지 않은 `lf-range` 기술을 사용한다. 거리 2 이상이면 초기 준비 가산점/지연 감점을 없앤다. 항해 0→1은 거리 증가 없이 QIC 보상이고, 1→2에서 실제 거리가 늘어난다.
- **임시 연결 수단:** 트와일라잇 지식 1·거리 +3 또는 보유 부스터 거리 행동이 다음 주 행동에서 합법이면 항해 부족도를 1에서 0.5로 낮춘다. 엔진이 탐사·사용 여부·지불·후속 대상까지 검사한다. 아직 탐사하지 않은 함선, 이미 사용한 행동, 지식 부족은 대안으로 세지 않는다. 일회성 행동이나 QIC 재고만으로 영구 항해 확보가 끝났다고 판단하지 않는다.
- **항해 연구:** 부족도에 따라 0→1 준비에 최대 8, 1→2에 최대 12를 추가한다. 맵에서 거리 1 증가로 닿는 빈 행성과 미탐사 함선 수에 따라 0.5~1배를 적용한다. 이 대상 수는 지리적 기회이며 즉시 건설/탐사할 자원이 있다는 보장은 아니다. 실제 실행은 엔진에서 검증한다.
- **다른 연구:** 항해 부족도에 따라 경제·과학 지연은 최대 −8, 나머지는 최대 −2다. 기존 수입·종족 능력·미션 평가는 유지한다. 고급 기술 목표가 있으면 별도 가치로 상쇄할 수 있으므로 연구를 금지하지 않는다.
- **고급 기술 목적지:** 그 트랙에 남아 있고 아직 소유하지 않은 고급 기술의 기존 효과 추정값, 레벨 4까지의 거리, 녹색 연방 토큰·덮을 기본 기술, 경쟁 상대의 획득 준비를 반영한다. `효과 추정 × 0.6 / (4−현재 레벨)`, 준비 미완료는 0.35배, 최대 10이다. 상대가 이미 획득 가능한 상태면 먼 추격은 할인하고, 자신도 준비되어 레벨 3이면 선점 가중치를 준다. 가져간 타일은 제외하며 4→5를 고급 기술 접근 향상으로 계산하지 않는다.
- **종족 예외:** 하이브·발타크는 항해 부족에 따른 일반 연구 감점/항해 가산점을 받지 않는다. 발타크는 기본 거리 1일 때 항해 +1 획득에 추가 12, 일반 종족은 8, 하이브는 3을 준다. 의회 전 발타크의 항해 전진 금지는 기존 엔진이 그대로 적용한다. 기술을 덮어서 일반 종족의 유일한 지속 거리 증가가 사라지면 최대 −8을 반영한다.
- 추가 가중치는 `max(0, (4−라운드)/3)`으로 1~3라운드에만 적용한다. 4~6라운드는 V3 평가를 그대로 따른다. 후보 축소, 실제 연구/기술 획득 결과 평가, 후속 탐색에 같은 함수를 사용한다. 일반 기술 아래 트랙의 자동 전진도 실제 상태 변화로 감지한다. 판단 로그에는 `navigationPlan`, `rangeTechnology`, `lostRange`로 남긴다.

이는 현재 상태에서 대안을 평가하는 탐색 지침이다. 여러 라운드의 항해 투자 약속을 GameState에 저장하거나 향후 함대 행동 선점을 보장하는 장기 계획기는 아니다. 가중치를 보상에 더하거나 기존 신경망 가중치를 수정하지 않았다.

## 규칙 확인

[연구](rules/actions/research.md), [발타크](rules/factions/bal-taks.md), [하이브](rules/factions/hive.md), [함선 행동](rules/lost-fleet/spaceships.md)을 확인하고 본판 PDF 20~22쪽, 확장 PDF 12~14쪽 본문을 대조했다. 본판 20쪽 우주 정거장의 거리 출발점, 21쪽 발타크의 항해 제한/의회 해제, 22쪽 레벨별 항해 거리, 확장 13~14쪽 일회성 거리 행동이 근거다. 사용자 설명은 전략 지침으로 분리했으며 엔진 규칙은 변경하지 않았다.

## 적용과 호환성

모델 미지정 새 서버 방·새 기본 자가 대국·새 학습은 `expert-strategy-v4`를 사용한다. `npm run build` 후 서버를 재시작하고 새 방에서 확인한다. 기존 방·학습 재개는 저장된 버전을 유지한다. `ai:play --learning ...`은 지정 모델의 전략을 따르므로 이전 모델로 실행하면 자동으로 V4가 되지 않는다.

새 학습을 시작할 때는 새 출력 경로에 `--strategy-version expert-strategy-v4`를 지정한다. V1~V3 모델/데이터를 V4로 바꿔 표시하거나 섞지 않는다. 잠재 가치는 V2/V3와 같은 `planning-liquidation-potential-v2`이고, 모델/데이터 전략 버전 검증은 별도로 유지한다. 이번 작업에서는 사용자 모델이나 실제 방 파일을 변경하지 않았으며 장기 학습을 시작하지 않았다.

## 검증

`tests/ai-navigation-priority.test.ts`: 본판·확장 2/3/4인 초반 연구, 지속/덮인 기술, 임시 거리 행동의 사용·자원·접근 제한, 하이브/발타크 예외, 발타크 기술 합법 획득, 고급 기술 선점·자격·레벨 4, 기술의 자동 연구, 유료 연구, 마지막 라운드, 실제 MCTS 항해 선택 및 공용 행동 경쟁을 검사한다.

`tests/ai_economy_model_test.py`: V4 초기화·작은 CPU 학습의 가중치 갱신과 V3 부모 혼합 거절을 확인한다. 합성 테스트 자료는 운영 학습 자료로 저장하지 않는다. 장기 대국 승률/점수 향상·MPS 성능·브라우저 실제 대국은 이번 검증 범위에 포함하지 않는다.

검증 결과: 관련 Node 테스트 91개 통과 후 전용 테스트를 13→17개로 보완하여 다시 모두 통과했다(중복 제외 총 95개). Python 9개, TypeScript strict 검사와 `npm run build`도 통과했다. 추가 검사는 유료 연구, V4 공용 행동 선택, 자동 전진이 불가능한 기술에서 가상의 연구 감점을 주지 않는 경우다.

실행한 명령:

```sh
node --experimental-strip-types --test --test-concurrency=2 tests/ai-navigation-priority.test.ts tests/ai-public-priority.test.ts tests/ai-planning-strategy.test.ts tests/ai-expert-strategy.test.ts tests/ai-economy-learning.test.ts tests/ai-human-learning.test.ts tests/ai-win-learning.test.ts
node --experimental-strip-types --test tests/ai-navigation-priority.test.ts
PYTHONPATH=.local/ai-python python3 tests/ai_economy_model_test.py
npx tsc --noEmit --target ES2022 --module ESNext --moduleResolution Bundler --allowImportingTsExtensions --skipLibCheck --types node --strict tests/ai-navigation-priority.test.ts server/ai-profile.ts server/learning-loop.ts server/win-dataset.ts server/value-client.ts
npm run build
```

# 연구 자체의 가치와 기술 선점 분리 · expert-strategy-v6

현재 새 실행의 기본값은 [파워 순환 v8](ai-power-circulation.md)이다. V7은 이 문서의 연구 독립 가치 정책을 유지한다. 아래 적용·검증 내용은 V6 도입 시점의 기록이다.

2026-11-29 사용자 보완: 상대가 경제 고급 기술을 먼저 가져갈 수 있어도 경제 연구를 선택할 수 있다. 본인은 경제 수입만으로 이익을 확보하고, 상대가 준비되지 않은 시점에 획득을 서두르게 압박할 수 있다. [사용자 전략 원칙](ai-strategy-policy.md)에 기록했다. 게임의 강제 규칙이 아니다.

## V5의 문제

V5는 확인된 선점 경로에서 뒤지거나 상대 경로만 확인될 때 연구/건설 행동에 최대 −8/−10을 추가했다. 연구의 수입·즉시 보상이 실제 상태 가치에 남아 있었으므로 이미 경제를 선택할 수는 있었지만, 선점 실패 자체를 별도의 행동 손실로 취급했다. 따라서 “상대가 먼저 가져갈 수 있으면 다른 트랙을 고르는 것이 개선”이라는 해석은 지나치게 단순했다.

또한 V1/V4에서 이어진 기술 목적지 가산점과 V5의 감점이 함께 들어가 있어 결과를 설명하기 어려웠다. V6는 경제를 일괄 상향하는 대신 독립 이익과 미확보 기술 기대값을 분리한다.

## 변경

- V5의 기술 경쟁 보정이 음수이면 그 감점을 행동 전체에 더하지 않는다.
- 그 연구 트랙의 고급 기술 목적지 가산점도 제외한다. 평가 함수에만 해당 고급 기술이 남지 않은 것처럼 보이는 임시 뷰를 제공한다. 실제 엔진·후보 합법성·맵·게임 저장·학습 상태에는 이 뷰를 전달하거나 저장하지 않는다.
- 실제 행동의 전후 상태 가치는 유지한다. 지불한 자원, 경제/과학의 남은 수입, 연구 보상·승점, 건물·종족·항해 준비 평가는 기존 엔진/평가를 따른다. 기본 기술의 자동 연구에도 같은 방식을 사용한다.
- 경쟁에서 앞설 경로가 확인되는 경우의 V5 가산점은 유지한다. 선점 가능한 행동을 모두 포기하도록 바꾸지 않는다.
- 후보 정렬·MCTS 행동 평가·자기 다음 행동까지의 전개에 같은 보정을 사용한다. 선점 패배 처리의 `technologyRace`는 0이며, 연구 이유에는 미확보 기술의 가산점이 들어가지 않는다.

**압박에 고정 보너스를 주지 않는다.** 상대가 실제로 기술 획득을 택한 분기에서는 엔진이 QIC 등 비용 지불, 녹색 토큰 소모, 기본 기술 덮기에 따른 수입 상실을 반영한다. MCTS는 해당 전후 상태를 평가할 수 있다. 상대가 무시하거나 다른 행동을 고르면 발생하지 않은 비용을 내 이익으로 미리 더하지 않는다.

이는 압박 전략을 막던 감점을 정리하고 탐색할 여지를 유지하는 변경이다. 상대가 얼마나 조급해지는지, 최적의 준비 시점보다 얼마나 일찍 획득했는지, 포기한 다른 행동의 장기 가치를 모두 추정하는 새 압박 모델은 아니다. V5의 두 주 행동/제한된 후보 경로, MCTS의 깊이·시간 한계는 유지한다. 상대가 기술을 얻는 것이 실제로 좋은 선택일 수도 있다.

## 적용과 모델

모델 미지정 새 방·새 기본 자가 대국·새 학습은 `expert-strategy-v6`다. `npm run build` 후 서버를 재시작하고 새 방을 만든다. 기존 방 및 `ai:play --learning ...`은 저장된 전략을 유지한다. 기존 모델 이름을 V6로 바꾸지 않는다.

새 학습은 새 출력 경로에 `--strategy-version expert-strategy-v6`를 사용할 수 있다. 모델·데이터의 전략 버전 격리, `planning-liquidation-potential-v2`, 최종 승리 우선 보상은 유지한다. 이번 작업은 탐색 정책 변경이며 운영 신경망 재학습이나 장기 학습 실행은 아니다.

## 근거와 검증 범위

[연구 규칙](rules/actions/research.md)의 본판 15·22쪽 수입/즉시 보상과 [기술 규칙](rules/tech-tiles.md)의 본판 13·24쪽 기본 기술 덮기 규칙을 따른다. 경제 고급 기술이 다른 플레이어에게 가도 자신의 경제 연구 수입은 사라지지 않는다. 규칙 구현은 변경하지 않았다.

`tests/ai-research-pressure.test.ts`는 본판·확장 2/3/4인에서 경쟁 패배 감점 제거와 독립 상태 가치 보존, 실제 MCTS의 경제 선택, 실현되지 않은 압박 보너스 부재, 선점 가능한 기술 행동 유지, 상대의 실제 QIC/토큰 지출·수입 덮기, 상대 획득 후 자신의 경제 수입 유지, 남은 수입이 없는 마지막 라운드의 나쁜 유료 연구를 확인한다. 합성 비교 상태를 운영 학습 데이터로 저장하지 않는다.

이 비교 상태에서는 V6의 경제 안내값이 V5보다 낮아지기도 한다. V5에 남아 있던 기술 목적지 가산점을 함께 제거했기 때문이다. 그럼에도 독립 수입으로 경제를 선택하는지 확인하며, 이를 경제 연구를 무조건 높이는 수정으로 해석하지 않는다. 값은 실제 VP가 아니다.

브라우저 실제 대국, 장기 승률/최종 점수, 상대를 의도적으로 서두르게 만드는 성공률은 검증하지 않았다.

검증 결과: 관련 Node 테스트 **129개**(새 전용 14개 포함), Python 모델 계약 테스트 **11개**, TypeScript strict 및 빌드 통과. Python의 V6 검사는 작은 CPU 학습에서 가중치 갱신과 V5 부모 모델 혼합 거절을 확인한 것으로, 운영 모델의 실력 향상 검사가 아니다.

```sh
node --experimental-strip-types --test --test-concurrency=2 tests/ai-research-pressure.test.ts tests/ai-technology-race.test.ts tests/ai-navigation-priority.test.ts tests/ai-public-priority.test.ts tests/ai-planning-strategy.test.ts tests/ai-expert-strategy.test.ts tests/ai-economy-learning.test.ts tests/ai-human-learning.test.ts tests/ai-win-learning.test.ts
PYTHONPATH=.local/ai-python python3 tests/ai_economy_model_test.py
npx tsc --noEmit --target ES2022 --module ESNext --moduleResolution Bundler --allowImportingTsExtensions --skipLibCheck --types node --strict tests/ai-research-pressure.test.ts server/ai-profile.ts server/learning-loop.ts server/win-dataset.ts server/value-client.ts
npm run build
```

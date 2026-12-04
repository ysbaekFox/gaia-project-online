# 짧은 탐색의 선택 확률과 목적 없는 토큰 구매 · v11

현재 기본 전략은 [v12](ai-early-charge.md)다. 아래는 v11 구현·검증 기록이며 v12도 탐색 확률과 토큰 구매 보완을 계승한다.

2026-11-29: 기오덴이 광석을 모두 토큰으로 바꾼 실제 방 기록을 확인하고 `expert-strategy-v11`로 보완했다. 게임의 자유 행동 규칙이나 사람의 합법 행동은 변경하지 않았다.

## 실제 원인

해당 방에는 이미 v10이 적용되어 있었다. 1라운드 주 행동 완료 직후 기오덴은 광석 11, 크레딧 15, 지식 0, QIC 1, 파워 구역 `[2,4,0]`이었다. 광석 9개를 토큰으로 바꾸고 다음 결정에서 남은 2개도 바꿨다.

첫 행동의 평가 점수는 −41.225, 사전 확률은 약 0.00061015였다. 그러나 설정된 64회 중 시간 제한까지 완료한 탐색은 9회였고, 방문한 후보 9개가 각각 한 번씩 방문되었다. 원시 방문 횟수에 기반한 무작위 선택은 이 행동에도 **1/9, 약 11.1%**를 부여했다. `END_TURN`의 사전 확률은 약 0.37646이었지만 실제 선택 확률은 똑같았다.

따라서 이전의 광석 지출·충전 지연 감점만으로는 해결되지 않았다. 최초 확장을 위한 한 번의 방문을 좋은 행동이라는 증거처럼 취급했고, 학습 표적도 그 균등 분포를 사용했다.

재현 자료는 [전환 직전 GameState](../tests/fixtures/ai-planning/geodens-ore-token-before.json)와 [실제 v10 선택 기록](../tests/fixtures/ai-planning/geodens-token-choice.json)이다. 방 참가 정보나 인증 정보는 포함하지 않는다.

## 선택 확률과 학습 표적

v11은 방문한 후보에 다음 가중치를 사용한다.

`weight = max(0, visits - 1) + prior / sum(visited priors)`

- 최초 방문은 제거하고, 방문한 후보 전체에 사전 확률 총량 1을 분배한다. 모두 한 번씩만 방문했다면 사전 확률을 보존한다.
- 재방문은 탐색의 추가 증거로 합산한다. 미방문 후보는 0이다. 방문 후보의 사전 확률이 모두 0이면 사전 질량만 균등 분배한다.
- 실제 선택은 이 가중치에 기존 라운드별 온도를 적용한다. 확률 탐색을 끈 경우 최대 가중치를 선택한다.
- 원시 `visits`, 평가값, 사전 확률은 진단용으로 보존한다. 별도 `policyWeight`와 `policyTargetVersion: search-evidence-prior-v1`을 기록한다.
- 데이터셋은 `policyTargets`, `policyPriors`, 원시 `visits`를 따로 저장한다. Python 학습기는 원시 값으로 가중치를 재계산해 누락·불일치를 거절한다. 사람의 실제 선택은 기존 원핫 표적을 유지한다.

이는 작은 탐색 예산에서 선택 분포가 망가지는 문제의 수정이다. 사전 정책이 항상 옳거나, 적은 탐색으로 장기 전략이 최적화된다는 보장은 아니다.

## 토큰 구매 후보 제한

I구역 토큰을 만드는 `ore-token`은 AI가 확인한 구체적인 후속 용도가 있을 때만 후보에 남긴다. 기존 전환 경로와 추가 가이아 프로젝트·제한된 연방 경로를 실제 엔진으로 실행하고, 하나 적게 구매하면 해당 행동을 할 수 없으며 비용을 포함한 평가 이익이 양수인지 확인한다. 예를 들어 토큰 5개에서 6개 제거 유물을 얻기 위한 1개 구매는 남기고, 같은 목적의 2개 구매는 제외한다.

주 행동이 끝난 뒤에는 I구역 토큰 구매를 다음 자기 행동으로 미룬다. 아직 실행할 수 없는 장기 충전 목적만으로 미리 광석을 소모하지 않는다. 다음 자기 행동 전개에서도 같은 필터를 적용한다. 제외 수는 `filteredTokenPurchases`로 기록한다.

이는 보수적인 **AI 후보 제한**이다. 더 긴 준비 경로의 유용한 구매까지 놓칠 수 있고, 연방 경로도 제한된 수만 검사한다. 인간의 토큰 구매, 제노스의 III구역 직접 전환, 소각과 다른 자원 교환을 게임 규칙에서 금지하지 않는다. 허용된 최소 구매가 모든 광석을 쓰는 구체적인 이익 경로라면 여전히 선택할 수 있다.

## 적용과 검증

모델 미지정 새 방과 새 학습의 기본 전략은 v11이다. 기존 방·모델·재개 실행은 저장된 전략을 유지한다. 서버 재시작만으로 진행 중인 v10 방을 바꾸지 않는다. v11 모델을 학습하려면 새 출력 경로와 `--strategy-version expert-strategy-v11`을 사용한다. v10 모델이나 방문 분포를 v11로 이름만 바꾸어 혼합하지 않는다.

실제 전환 직전 상태에서 1~11개 구매의 사람 요청은 합법으로 유지하면서 AI 후보에서는 제외됨을 검사했다. 세 가지 시드의 확률 MCTS 실행에서 토큰 구매가 없는 후보·선택과 엔진 실행, 상태 불변성을 확인했다. 실제 v10 기록의 확률 재계산, 재방문 가중치, 최소 유물 구매 허용, Python CPU의 작은 학습 실행과 구형 부모 모델·잘못된 표적 거절도 검사했다.

관련 Node 회귀 **205개**, Python 경제 모델 검사 **17개**, `npm run build` 및 관련 서버·테스트의 엄격 TypeScript 검사가 통과했다. Node 검사는 다음 명령으로 실행했다.

```sh
node --experimental-strip-types --test \
  tests/ai-evidence-search.test.ts tests/ai-exploration.test.ts \
  tests/ai-observation-candidates.test.ts tests/ai-planning-strategy.test.ts \
  tests/ai-expert-strategy.test.ts tests/ai-navigation-priority.test.ts \
  tests/ai-research-pressure.test.ts tests/ai-activation.test.ts \
  tests/ai-power-circulation.test.ts tests/ai-early-development.test.ts \
  tests/ai-fleet-investment.test.ts tests/ai-win-learning.test.ts \
  tests/ai-economy-learning.test.ts tests/ai-human-learning.test.ts
python3 tests/ai_economy_model_test.py
npm run build
```

전체 대국의 실력 향상, MPS 장기 학습, 브라우저에서 진행 중인 방의 복구는 이번 검증에 포함하지 않는다. 기존 방의 소모된 광석을 되돌리거나 서버를 자동 재시작하지 않았다.

# 1라운드 파워 충전 우선 · expert-strategy-v12

현재 기본 전략은 [v13](ai-free-action-plans.md)이다. 아래는 v12 구현·검증 기록이며 v13도 1라운드 충전 수락 정책을 유지한다.

2026-11-29 사용자 지침: 초반 파워 수급의 미래 가치는 매우 크므로, 1라운드에 받을 수 있는 충전을 무작위로 거절하지 않는다.

## 실제 방 진단

v11 실제 방의 1라운드 네뷸라(p4)는 파워 `[0,6,0]`, 승점 10에서 1충전 제안을 받았다. 비용 없이 `[0,5,1]`로 바뀌는 기회였다. 수락 평가 2.25, 거절 평가 0으로 수락을 더 좋게 보았지만, 8회 탐색 중 수락 5회·거절 3회 방문 후 확률 선택이 거절을 골랐다. v11의 보정된 확률도 수락 약 66%, 거절 약 **34%**였다.

이는 v10에서 발생한 최초 방문 균등화와 다르다. v11 보정은 정상 적용됐지만, 후속 탐색에서 방문한 거절을 확률 선택 후보로 계속 남겼다. 기존 초반 충전 가산점은 충전량과 무관하게 2였고, 가산점만 늘리면 거절 확률이 작게나마 남는다.

[실제 충전 직전 상태](../tests/fixtures/ai-planning/round-one-charge-before.json)와 [실제 v11 탐색 기록](../tests/fixtures/ai-planning/round-one-charge-choice.json)을 회귀 자료로 보존한다. 참가자 인증 정보는 포함하지 않는다.

## 변경

- **1라운드에 양수의 합법 충전 선택지가 있으면 거절을 AI 후보에서 제외한다.** 초반 수급을 확률 탐색의 실패 사례로 반복하지 않도록 명시적인 운영 원칙을 적용했다. 임의의 큰 승점 보상이나 무료 자원을 주는 변경은 아니다.
- 모든 합법 수락 경로는 비교한다. 타클론의 브레인스톤 이동과 새 토큰 획득 전후 선택을 하나로 강제하지 않는다.
- 패스한 플레이어도 같은 정책을 따른다. 승점·충전 여지 부족에 따른 부분 충전은 엔진이 계산한다. 실제 충전이 전혀 불가능하면 거절을 유지한다.
- 2~6라운드의 거절 판단은 기존 정책을 유지한다. 사람의 수락·거절 권한도 그대로다.
- MCTS 후보·롤아웃·다음 자기 행동 전개에 같은 제한을 적용한다. 구형 Qdrant 검색과의 혼합 설정은 실행 전에 거절한다. `filteredEarlyChargeDeclines`로 제외 수를 기록한다.
- v11의 목적 있는 최소 토큰 구매 정책과 `search-evidence-prior-v1` 학습 표적을 계승한다.

규칙 근거: 본판 PDF **17쪽**의 상대 건설 충전, 실제 충전량−1 승점, 승점/용량 부족 시 부분 충전, 패스 후 수락 및 **20쪽** 타클론 의회. [파워 규칙](rules/power-system.md)의 기존 사용자 확인도 유지한다. PDF는 거절을 허용한다. 1라운드 수락 우선은 사용자와 합의한 AI 전략이며 공식 강제 규칙이 아니다.

## 적용과 검증 범위

모델 미지정 새 방·새 학습의 기본 전략은 `expert-strategy-v12`다. 기존 방과 모델은 저장된 전략을 유지한다. 새 코드로 서버를 재시작하고 새 방을 만들어 적용한다. 기존 학습 재개는 v12로 자동 전환하지 않으며, 새 학습은 새 출력 경로와 `--strategy-version expert-strategy-v12`를 사용한다. v11 부모 모델과 v12 학습을 암묵적으로 혼합하지 않는다.

`tests/ai-early-charge.test.ts`에서 실제 거절 상태와 세 가지 확률 탐색 시드, 모든 종족의 충전 응답, 본판/확장 2·3·4인 셋업 후 응답, 승점 0/부족·용량 부족·타클론·패스 후 충전·후반 거절·호환되지 않는 검색 설정을 검사한다. 모든 종족 검사는 같은 충전 상태에서 종족을 교체한 응답 검사이며, 각 종족의 전체 대국 검증을 의미하지 않는다. Python 경제 모델 검사에 v12의 CPU 학습·표적 검증·v11 부모 격리를 추가했다.

최종 관련 Node 회귀 **173개**, Python 경제 모델 검사 **18개**, 빌드와 관련 서버·테스트 엄격 타입 검사가 통과했다. 최초 병렬 검사에서는 기존 v10 함대 탐색이 시간 예산 내에 다른 행동을 선택했고, 순차 실행에서는 통과했다. 새 검사의 지원하지 않는 Qdrant 혼합 설정도 기존 계약에 맞게 거절을 기대하도록 바로잡았다. 별도 `ai-search.test.ts`의 기존 본판/확장 2·3·4인 완주·재현 검사도 통과했으나 이는 v12 전체 대국 성능 검증이 아니다.

```sh
node --experimental-strip-types --test --test-concurrency=1 \
  tests/ai-early-charge.test.ts tests/ai-evidence-search.test.ts \
  tests/ai-exploration.test.ts tests/ai-observation-candidates.test.ts \
  tests/ai-planning-strategy.test.ts tests/ai-expert-strategy.test.ts \
  tests/ai-power-circulation.test.ts tests/ai-fleet-investment.test.ts \
  tests/ai-win-learning.test.ts tests/ai-economy-learning.test.ts \
  tests/ai-human-learning.test.ts
python3 tests/ai_economy_model_test.py
npm run build
```

실제 방 상태나 플레이어 자원을 소급 수정하지 않았다. 브라우저 대국, GPU 장기 학습, 최종 점수 개선은 이번 검증에 포함하지 않는다.

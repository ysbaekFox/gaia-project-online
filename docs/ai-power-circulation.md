# 광석 보존과 파워 순환 · expert-strategy-v8

현재 새 실행의 기본값은 [초반 발전 v9](ai-early-development.md)다. V8의 광석 보존·파워 순환 정책은 유지한다. 아래 적용·검증은 V8 도입 시점 기록이다.

2026-11-29 사용자 지침: 광석으로 토큰을 계속 사는 운영은 지양한다. 토큰이 많다고 항상 좋은 것이 아니며 I구역의 대기 토큰은 III구역 충전을 지연시킨다. 특히 초반에 충전 수급이 약하면 유물 획득, II구역 소각으로 좋은 공용 행동 사용, 파워를 자원으로 전환해 추가 건설하는 선택을 비교한다. 종족·남은 수입·목적에 관계없이 일정 개수를 정답으로 강제하지 않는다.

## 원인과 변경

현재 환경에는 제보한 실제 방의 `.local/rooms.json`이 없어 그 방의 개별 판단을 재현하지 못했다. 코드에서는 광석→토큰에 별도 광석 보존 감점이 없고, 일반 자유 행동 감점은 수량과 무관하게 한 번 적용되는 것을 확인했다. I구역 증가가 충전 수용량 예측을 늘려 좋게 평가될 여지도 있다. 반대로 소각에는 용도와 무관한 토큰 감점이 있었다.

V8은 기존 엔진과 V7의 유물/행동 평가를 재사용한다. 게임 규칙과 보상식, 신경망 입력 크기는 변경하지 않았다.

- **광석 지출은 개수대로 평가:** `ore-token`과 확장 제노스의 `xenos-token`은 개당 `−(3+h)`의 탐색 보정. `h=max(0,6−round)/5`로 초반 광석의 기회비용을 더 크게 잡는다. 기존 상태 평가에 더하는 초기 정책 가중치이며 승점을 직접 차감하지 않는다.
- **I구역 정체:** 일반 토큰 구매에는 개당 `−h`를 추가한다. 다음 수입의 충전이 현재 I구역 대기보다 많으면 `−0.5h`, 현재 패스하지 않은 인접 상대가 있으면 `−0.25h`로 완화한다. 인접은 거리 2 이내 건물 기준의 충전 기회일 뿐 확정 충전이 아니다. III에 직접 놓는 제노스에는 I구역 지연을 적용하지 않는다.
- **구체적인 용도:** 전환 뒤 새로 합법이 되는 공용 행동·유물·광산·교역소·연구소·의회·아카데미를 실제 엔진으로 검사한다. 필수 후속 선택까지 완료하고 비용·자원 상한·수입·기술 선택을 반영한다. 소각은 추가 파워→자원 전환 한 번을 거쳐 건설하는 경로도 확인한다. 새로운 주 행동을 이미 할 수 있었거나 전환 횟수를 하나 줄여도 같은 행동을 할 수 있으면 해당 경로 가산점을 주지 않는다.
- **필요한 소각을 후보에 남김:** 유효한 경로가 있으면 기존의 일괄 소각 감점을 제거하고, 순위 힌트의 `−10−횟수` 대신 실제 경로 이익을 사용한다. 실제 버려진 토큰과 미래 충전 가치 손실은 상태 평가에 남는다. 경로 가산점은 최대 `6×(0.5+0.5h)`이며 소각/전환 자체를 무제한 보상하지 않는다.
- **용도 없는 파워 전환:** 확인된 경로가 없는 `power-*` 자유 전환에는 횟수당 `−0.75h`를 더한다. 마지막 라운드에는 이 감점이 없어 실제 청산 점수를 얻는 전환을 막지 않는다.
- **유물:** 이미 가진 토큰을 유물에 쓰는 V7의 효과·추가 건설 평가를 유지한다. 토큰이 하나 모자라 광석을 쓰는 합법 경로도 검사하지만 광석 비용 감점은 면제하지 않는다. 토큰 소모가 이익이라고 무조건 판단하지 않는다.

`src/ai/power-circulation-strategy.ts`의 `powerCirculation`은 순환 토큰 수, I구역 대기, 다음 수입의 충전·새 토큰, 인접 상대 수, 다음 III 토큰까지 필요한 충전을 구분한다. 브레인스톤은 순환에서 한 토큰이다. 아이타 소각의 가이아 이동과 네뷸라 의회의 두 배/혼합 교환은 엔진을 그대로 따른다.

탐색 기록의 `guidance.reasons`에 `oreForTokens`, `chargeCongestion`, `idlePowerConversion`, `conversionRoute`가 남는다. 이유값은 VP 보상이 아니라 후보 비교용 안내값이다.

## 범위와 한계

경로마다 최대 8개 새 합법 행동을 완료해 비교하고, 소각 이후 전환은 최대 24개 요청·종류별 6회까지 검사한다. 필수 선택 완료는 기존 V7의 8단계·64회 실행·폭 4 제한을 따른다. 동일 상태/행동의 결과를 캐시한다. 제한 안에서 못 찾은 경로를 규칙상 불가능하다고 취급하지 않는다.

이미 주 행동을 했거나 필수 선택·상대 충전 처리가 남은 상태에서는 다음 주 행동을 같은 턴에 할 수 있다고 가정하지 않는다. 엔진이 허용하는 주 행동 이후 자유 행동은 그대로 남는다. 함선 탐사·가이아 프로젝트·모든 개인 행동을 목표로 하는 전환 연계와 장기 토큰 최적 수량까지 완전 탐색하는 기능은 아니다. 선택 시점에는 실제 상태에서 다시 판단하므로 미리 본 경로를 반드시 실행하는 계획 고정 기능도 아니다.

이번 작업은 탐색 정책 보완이다. 장기 자가 대국, 운영 모델 재학습, 전체 대국 처리량·승률·최종 점수 비교, 브라우저의 실제 방 검증은 실행하지 않았다. 아래 합성 테스트를 학습 자료로 저장하지 않는다.

## 규칙 근거

[파워 순환](rules/power-system.md), [자유 행동](rules/resources.md), [유물](rules/lost-fleet/artifacts.md)을 읽고 본판 PDF 9·16쪽 및 확장 PDF 9쪽 본문을 대조했다. I→II 우선 충전, III→I 사용, II 소각, 자기 턴의 자유 행동, Twilight 유물의 비용을 확인했다. 이번 변경은 전략이며 기존 종족별 판정·사용자 확인 규칙은 수정하지 않는다.

## 적용

모델 미지정 새 방·새 학습의 기본값은 `expert-strategy-v8`이다. `npm run build` 후 서버를 재시작하고 새 방을 만든다. 기존 방·학습·`ai:play --learning ...`의 모델은 저장된 전략을 유지하며 자동 전환하지 않는다. 새 학습에는 새 출력 경로와 `--strategy-version expert-strategy-v8`을 쓴다. V7 부모 모델을 V8로 이름만 바꾸거나 이전 데이터와 자동 혼합하지 않는다.

보상 목표와 `planning-liquidation-potential-v2`는 유지한다. Python 학습/추론·서버 프로필·MCTS 모두 V8을 인식하며 전략 버전별 모델·데이터 계약을 유지한다.

## 검증

`tests/ai-power-circulation.test.ts`는 본판/확장 2·3·4인의 불필요한 토큰 구매 억제, 대량 전환 비용, I구역 정체, 필요한 소각→공용 행동, 파워→자원→건설, 소각→자원→건설, 부족한 유물 토큰 보충, 최소 전환 횟수, 타클론/아이타/네뷸라/제노스, 마지막 라운드 자원 청산, 주 행동 이후 잘못된 연계를 검사한다.

실제 MCTS로 한 상태에서는 토큰 구매 대신 업그레이드와 기술 선택을 실행했고, 다른 상태에서는 소각을 선택하고 다음 판단에서 공용 행동을 실행했다. 개별 합성 상태의 결과이며 모든 대국에서 토큰 구매율이 감소했다는 통계는 아니다.

검증 결과: 기존 관련 Node 회귀 **145개**, V8 전용 **20개**, Python 모델 계약 **13개** 통과. 마지막 라운드 감점의 음수 0 표현을 바로잡고 전용 20개를 다시 실행했다. TypeScript strict와 빌드도 통과했다. Python은 작은 CPU 학습으로 V8 가중치 갱신과 V7 부모 혼합 거절을 확인했으며 운영 모델을 생성·승격하지 않았다.

```sh
node --experimental-strip-types --test --test-concurrency=2 tests/ai-power-circulation.test.ts tests/ai-activation.test.ts tests/ai-research-pressure.test.ts tests/ai-technology-race.test.ts tests/ai-navigation-priority.test.ts tests/ai-public-priority.test.ts tests/ai-planning-strategy.test.ts tests/ai-expert-strategy.test.ts tests/ai-economy-learning.test.ts tests/ai-human-learning.test.ts tests/ai-win-learning.test.ts
PYTHONPATH=.local/ai-python python3 tests/ai_economy_model_test.py
npx tsc --noEmit --target ES2022 --module ESNext --moduleResolution Bundler --allowImportingTsExtensions --skipLibCheck --types node --strict tests/ai-power-circulation.test.ts server/ai-profile.ts server/learning-loop.ts server/win-dataset.ts server/value-client.ts
npm run build
```

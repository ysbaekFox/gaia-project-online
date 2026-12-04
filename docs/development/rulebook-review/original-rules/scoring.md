# 점수 시스템 (Scoring)

## 목표

게임에서 승점을 획득하는 다양한 방법과 최종 점수 계산 방법을 정의한다.

## 규칙 설명

### 점수 유형

점수는 크게 다음으로 구분된다:

1. **라운드 점수 (Round Score)**: 라운드 미션에 따라 해당 라운드 중에 즉시 획득
2. **즉시 점수 (Instant Score)**: 특정 행동이나 조건 충족 시 즉시 획득
3. **최종 점수 (Final Score)**: 게임 종료 시 계산되는 점수

---

### 라운드 점수 (Round Missions)

상세 내용: [round-missions.md](./round-missions.md) 참조

---

### 즉시 점수

즉시 점수의 상세 규칙은 아래 문서를 단일 참조로 사용한다.

| 점수 출처 | 상세 규칙 문서 |
|-----------|----------------|
| 라운드 미션 점수 트리거 | `round-missions.md` |
| 기술 타일 점수 트리거 | `tech-tiles.md` |
| 연방 토큰 인쇄 점수/재발동 | `federation-tokens.md` |
| 연구 5레벨/연구 관련 즉시 점수 | `actions/research.md` |
| 잃어버린 함대 인공물/우주선 점수 | `lost-fleet/index.md` |
| 최종 미션 점수 | `final-missions.md` |

적용 타이밍 순서는 `turn-structure.md`의 행동 해석 순서를 따른다.

### 트리거 용어 정리

- `RM-FED-5VP`: **연방 토큰 획득 이벤트**가 발생할 때마다 계산한다.
- `FED-5VP`(고급 기술 타일): **타일 획득 시점 1회**만 계산한다.
- 두 트리거는 서로 다른 이벤트이므로, 같은 행동에서 각각의 조건이 만족되면 별도로 계산한다.

---

### 최종 점수 계산

게임 종료 시 다음을 모두 합산:

1. **즉시 획득한 점수** (누적)

2. **연구 트랙 점수:**
   - 각 연구 분야에서 3·4·5레벨에 도달한 레벨 하나당 승점 4점
   - 예: 3레벨 2개, 4레벨 1개, 5레벨 1개 = 4×4 = 16점

3. **최종 미션 점수:**
    - 상세 내용: [final-missions.md](./final-missions.md) 참조

4. **승자 판정:**
   - 총점이 가장 높은 플레이어가 승리한다.
   - 최고 총점이 동률이면 해당 플레이어들은 공동 우승으로 처리한다.

---

### 최종 미션 (Final Missions)

최종 미션의 종류/동률/점수 배분 상세는 `final-missions.md`를 단일 참조로 사용한다.

## 상태 요소

- `player.victoryPoints`: 현재 승점
- `player.researchScores`: 연구 트랙 점수 합계
- `player.finalMissionScores`: 최종 미션 점수
- `player.totalScore`: 총 점수

## 관련 액션

- `SCORE_ROUND_MISSION`: 라운드 미션 점수 획득
- `SCORE_INSTANT`: 즉시 점수 획득
- `CALCULATE_FINAL_SCORE`: 최종 점수 계산

## 예외 규칙

- 각 종족마다 점수에 영향을 주는 고유 능력이 존재
- 기술 타일, 연방 토큰 뒷면 상태 등에 따른 점수 변형 존재

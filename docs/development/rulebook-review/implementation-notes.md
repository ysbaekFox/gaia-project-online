# 규칙 본문에서 분리한 개발 메모

현재 앱 구현의 검증 결과가 아니다. 이전 문서에 있던 구현 정책·설계 초안은 [원문 보관본](original-rules/index.md)에 보존하고, 여기서는 위치와 룰북과의 차이를 정리한다. 이번 작업에서 엔진·UI·테스트 코드는 수정하지 않았다.

| 개발 주제 | 보존한 원문 |
|---|---|
| 행동 ID·UI/저장/RL 공통 카탈로그 | [action-catalog.md](original-rules/action-catalog.md) |
| 액션 payload·비용 지불·슬롯 식별·검증 계약 | [payloads.md](original-rules/payloads.md) |
| 구현 디렉터리·현재 구현/미구현 판단 | [structure-review.md](original-rules/structure-review.md) |
| 셋업 입력·랜덤 확정·4인 정책·보드/플레이어 상태 | [setup.md](original-rules/setup.md), [game-structure.md](original-rules/game-structure.md) |
| 단계 상태·수입/충전 요청·이벤트 순서 | [turn-structure.md](original-rules/turn-structure.md), [power-system.md](original-rules/power-system.md) |
| axial 좌표·칸/섹터 데이터 | [geometry.md](original-rules/geometry.md), [map.md](original-rules/map.md) |
| 행동별 관련 상태·payload | [행동 목차](original-rules/actions/main-actions.md)와 해당 폴더의 개별 문서 |
| 기술·연방·함선·유물 ID와 상태 모델 | [tech-tiles.md](original-rules/tech-tiles.md), [federation-tokens.md](original-rules/federation-tokens.md), [lost-fleet/index.md](original-rules/lost-fleet/index.md) |
| 종족 훅·미구현 메모·과거 시작 수치 | [종족 목차](original-rules/factions/index.md)와 종족별 문서 |

## 룰북과 충돌하는 과거 문서의 정책

- 4인 전용과 무작위 종족/선 플레이어는 앱 정책일 수 있지만 대전 규칙의 전제는 아니다. 인원별 셋업·구조물 순서를 따른다.
- `reactivationUsed`로 연방 토큰마다 게임 중 한 번만 반복하도록 막는 설계는 본판 23쪽에 근거가 없다. 공용 행동 칸의 라운드 제한과 구분해야 한다.
- 패스 순서대로 전체 순서를 바꾸는 구현은 선택한 가변 턴 순서 모드에만 맞는다(본판 19쪽).
- 파워 충전 전량/거절 검증은 충전 용량·승점 부족의 부분 충전 예외를 처리해야 한다(본판 17쪽).
- 시작 구조물 배치와 본게임 건설은 비용·거리·점수·수동 충전 발생 여부가 다르다.
- 구조물 수입은 개인 보드의 드러난 칸을 읽어야 한다. “광산 업그레이드마다 광석 수입 -1”, 모든 종족 공통 교역소 수입표는 근거가 부족하다.
- 기술 획득의 연구 전진을 항상 강제하거나 모든 보상→연구의 일률적 순서로 규정한 기존 메모는 본판 13쪽의 선택·자격 규칙과 다시 대조해야 한다.
- 함선 업그레이드의 광석 추가 비용, 3크레딧 테라포밍 행동, 2인 셔틀 2개/유물 2개 및 확장 경제 오버레이를 재검토해야 한다.
- 모웨이드 링은 게임당 한 번이 아니라 라운드당 한 번이다. 다카니안의 첫 섹터 보상은 Deep Space도 포함한다. 매드안드로이드의 최저 연구 행동은 의회 조건이 아니다.
- 확장 QIC 관련 고급 기술의 기존 `SA-QIC-4VP` 이름만으로 특별 행동인지, QIC 지출마다 발동하는지 확정하면 안 된다. 사용자 확인으로 정리한 [기술 타일 규칙](../../rules/tech-tiles.md)에 따라 함선 공용 QIC 행동 한 번마다 4승점으로 적용한다.

이 항목들은 **이전 문서와 PDF의 차이**다. 현재 TypeScript 엔진에 동일한 문제가 남았다고 확인한 것은 아니다. 코드 수정은 별도 작업으로 남긴다.

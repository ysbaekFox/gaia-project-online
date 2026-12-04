# 마일스톤 6 룰북 대조 개발 기록

2026-11-10. 이번 변경 범위는 문서뿐이다. 현재 규칙의 시작점은 [규칙 목차](../../rules/index.md)다.

- [분리한 구현 메모와 후속 검토](implementation-notes.md)
- [대조 결과·근거 페이지·검증 기록](review-report.md)
- [수정 전 49개 문서와 보존 체크섬](original-manifest.md)
- [수정 전 규칙 목차](original-rules/index.md)

`original-rules/`는 기존 규칙·타입·상태·payload·미구현 설명을 **바이트 단위 원문 그대로** 보관한다. 이 폴더의 규칙 주장과 구현 상태는 오래되었거나 틀릴 수 있다. 현재 규칙으로 인용하거나 현재 코드가 구현했다고 간주하지 않는다. 당시의 상대 경로/코드 표기도 원문 보존을 위해 그대로 두었다.

개발 전용 세 문서는 규칙 폴더에서 이 보관 경로로 옮겼다.

- [행동 ID 카탈로그](original-rules/action-catalog.md)
- [payload 초안](original-rules/payloads.md)
- [구조 검토·미구현 기록](original-rules/structure-review.md)

나머지 46개 문서에 섞여 있던 개발 메모도 동일 상대 경로의 보관본에 모두 남아 있다. 전체 원문을 보관했으므로 규칙 문단 사이에 숨어 있던 구현 정책도 삭제되지 않았다.

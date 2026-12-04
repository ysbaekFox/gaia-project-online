# 맵 셋업 구현 근거

## 룰북

저장소 `en_gaia_rulebook.pdf`의 **인쇄 페이지 = PDF 페이지** 기준입니다. 텍스트와 4·19쪽 도판을 직접 확인했습니다.

- **2쪽 Components**: 섹터 01~10, 그중 05·06·07이 양면.
- **4쪽 Game Board / Setup for 1 and 2 players**: 01~07 사용, 05·06·07의 outlined side 사용. 중심 03, 위 왼쪽부터 시계방향으로 01·05·06·07·04·02인 도판으로 맵 형태를 확정했습니다.
- **19쪽 Variable Game Board / 1 or 2 Players**: 같은 7개 섹터와 outlined 면을 사용합니다. 기본 셋업과 같은 맵 형태를 유지하면서 모든 섹터의 위치를 랜덤으로 바꾸고 각 타일을 회전할 수 있습니다. 같은 종류 행성의 직접 인접을 금지합니다. 랜덤 생성은 최대 5,000회 후보를 검증하며, 실패 시 기존 맵을 유지합니다.
- 4쪽 본문의 Advanced Setup 안내는 “page 18”로 적혀 있으나, 실제 Variable Game Board 절은 **19쪽**입니다.

일반 2인 가변 맵 규칙은 명확하며 추가 룰 해석 확인이 필요하지 않았습니다. 게임 전체에서는 종족 선택 후 맵을 조립하지만, 이번 마일스톤은 독립적인 맵 셋업 도구입니다. 유효한 랜덤 후보를 채택하는 방식이며 게임의 전략적 균형/종족별 공평함까지 보장하는 생성기는 아닙니다.

## 자산 조사

실제 PNG의 번호 표시와 행성을 확인하고 룰북 4쪽의 solid/outlined 예시 및 기본 배치 도판과 대조했습니다. 파일 접미사만으로 면을 정하지 않았습니다.

| 섹터 | 파일 (`assets/sector_tiles/main_tiles/`) | 면 | 본판 2인용 |
| --- | --- | --- | --- |
| 01~04 | `map_tile_01.png` ~ `map_tile_04.png` | standard (단일) | 사용 |
| 05 | `map_tile_05a.png` / `map_tile_05b.png` | solid / outlined | b 사용 |
| 06 | `map_tile_06a.png` / `map_tile_06b.png` | solid / outlined | b 사용 |
| 07 | `map_tile_07a.png` / `map_tile_07b.png` | solid / outlined | b 사용 |
| 08~10 | `map_tile_08.png` ~ `map_tile_10.png` | standard (단일) | 제외 |

모든 일반 섹터는 **650 × 705 PNG**, 각 19칸입니다. b면의 차이는 다음과 같습니다.

- 05: 아래 끝 노란 행성 제거.
- 06: 왼쪽 위 안쪽 갈색 행성 제거.
- 07: 위 안쪽 빨간 행성이 가이아로, 오른쪽 아래 안쪽 가이아가 갈색으로 변경되고 오른쪽 위 바깥 갈색 행성 제거.

**본판 2인용 필수 타일 누락 없음.** 개발용 샘플로 대체하지 않았습니다.

확장 자산도 실제 이미지를 확인하고 별도 카탈로그에 분류했습니다. 본판 생성에는 포함하지 않습니다.

- `assets/sector_tiles/deep_sector_tiles/map_deep_11a.png` ~ `map_deep_18b.png`: 16개, 286 × 283, 데이터 종류 `DeepSpace`.
- `assets/sector_tiles/interface_tiles/`: asteroid_1~4, empty, proto, rebellion, tfmars, twilight, eclipse 10개, 165 × 142, 데이터 종류 **`Interspace`**. 폴더는 실제 이름 `interface_tiles` 그대로 유지.
- 확장 게임 규칙과 해당 자산의 게임 내 사용 가능 여부는 후속 확장 마일스톤에서 `en_gaia_lost_fleet_rulebook.pdf`와 대조할 범위입니다.

**현재 경로:** 섹터 PNG는 자산 정리에서 `assets/sector_tiles/`로 이동했으며 PDF는 기존 위치를 유지합니다. `src/assets.ts`의 Vite glob이 기존 `assets/sector_tiles/main_tiles/` 이미지를 번들 자산으로 가져옵니다.

## 좌표와 이미지 보정

flat-top axial 좌표: 오른쪽 아래 방향 q, 아래 방향 r. 각 섹터는 `max(|q|, |r|, |q+r|) ≤ 2`인 19칸입니다. 빈 우주도 명시적으로 `planet: null`을 가집니다. 행성 종류는 색상에 대응하는 terra/blue, desert/yellow, swamp/brown, oxide/red, volcanic/orange, titanium/gray, ice/white, gaia/green, transdim/purple입니다.

원본 중심은 `(325, 352.5)`, 가로 반지름 81.25px, q열 간격 121.875px, 세로 인접 중심 간격 141px입니다. PNG는 이상적인 정육각형 높이 703.64564…px보다 약 1.35px 크게 래스터화되어 있습니다. SVG image를 `650 × (5√3 × 81.25)`로 표시하고 `preserveAspectRatio="none"`으로 세로 약 0.19%를 보정합니다. 이미지 원본 기준 위 끝 칸 중심 `(325,70.5)`, 왼쪽 위 끝 `(81.25,211.5)`, 오른쪽 아래 `(446.875,564)`를 좌표 테스트의 독립 기준점으로 사용합니다.

- 픽셀: `x = 1.5 × 81.25 × q`, `y = √3 × 81.25 × (r + q/2)`.
- 시계방향 60° 회전: `(q,r) → (-r,q+r)`.
- 섹터 PNG 전체에 translate/rotate 적용. 클릭 영역은 동일한 회전식을 적용한 전역 axial 좌표에 표시.
- 중심 슬롯: `(0,0), (-2,-3), (3,-5), (5,-2), (2,3), (-3,5), (-5,2)`.
- 총 133칸, 행성 40개. 6가지 각도의 모든 칸에 대해 SVG 회전 행렬과 axial 변환의 픽셀 위치 일치를 자동 테스트합니다.

## 저장 형식

```json
{
  "schemaVersion": 1,
  "rulesMode": "base",
  "playerCount": 2,
  "sectors": [
    { "id": "03", "face": "standard", "center": { "q": 0, "r": 0 }, "rotation": 0 }
  ]
}
```

위 예시는 섹터 필드 설명용이며 실제 JSON에는 7개가 모두 들어갑니다. 회전값은 시계방향 도 단위로 `0/60/120/180/240/300` 중 하나입니다. 이미지 경로, 선택 상태, 칸 좌표는 저장하지 않습니다. 칸 좌표는 고정 카탈로그와 저장된 배치로 재구성합니다. 역직렬화는 스키마·모드·인원·섹터·면·중심 슬롯·회전·중복 좌표·행성 인접을 검사하고 난수를 호출하지 않습니다.

## 검증 기록

- `npm test`: **9/9 통과**, Node.js 25.2.1.
- 1,000개 seed의 랜덤 배치, 6개 회전 및 7개 중심 슬롯 확인.
- 원본 이미지 중심 기준 좌표 및 회전 행렬 비교 통과.
- JSON을 실제 임시 파일에 저장한 뒤 50개 맵을 복원, 배치와 모든 전역 칸 동일. 복원 중 난수 호출 금지 검증.
- 잘못된 면·섹터 중복·형태·회전·스키마 등 거부, 같은 행성 인접 감지, 제한 횟수 실패 검사 통과.
- 로컬 TypeScript 컴파일러의 전체 소스 구문 변환 검사 통과. 의존성 없는 map 모듈의 strict 타입 검사도 진단 0개로 통과했습니다.
- npm 설치는 레지스트리 접근 `ENOTFOUND`로 실패. 전체 React/Vite 빌드와 브라우저 테스트는 미검증입니다.
- 설치된 Chrome 실행 시 종료 코드 134 (일반 headless 및 임시 프로필 재시도 모두 동일). 브라우저 클릭·다운로드를 직접 확인했다고 주장하지 않습니다.
- `npm run test:browser`에 실제 PNG 로드, 랜덤 생성, 전 각도 중앙/가장자리 클릭, 토스트, 키보드 선택, 다운로드 JSON/DOM 일치, 생성 실패 후 기존 배치 유지, 모바일 검증을 준비했습니다. 실행 성공 시 `test-results/desktop.png`, `mobile.png`, `browser-map.json` 생성.

완료 조건 중 **브라우저 직접 확인 및 프로덕션 빌드 검증은 미완료**이며 네트워크/브라우저 실행이 가능한 환경에서 위 명령으로 마무리해야 합니다.

# 현재 구현을 GitHub에 올리기

대상: `https://github.com/ysbaekFox/gaia-project-rl-agent.git`.

현재 작업 폴더에는 Git 이력이 없다. 업로드 스크립트는 원격 `main`을 별도 폴더에 복제한 뒤 현재 구현을 추가하므로 기존 커밋·LICENSE·원격 전용 파일을 유지한다. 강제 푸시하지 않는다. 로컬 작업 폴더와 실행 중인 서버 데이터를 바꾸지 않는다.

프로젝트 루트에서 준비 파일만 만들기:

```sh
python3 scripts/publish-github.py
```

`.local/github-upload/current-implementation.tar.gz`와 파일별 경로·크기·SHA-256을 담은 `manifest.json`이 생성된다. 소스·테스트·에셋·룰북·문서·패키지 잠금 파일을 포함하고 `.local/`, 계정·방 저장 파일, 학습 데이터, `node_modules/`, 빌드 결과, 테스트 출력, 환경 설정·키 파일은 제외한다. 디렉토리/루트 파일 허용 목록은 스크립트에 명시되어 있다.

실제 커밋·업로드:

```sh
python3 scripts/publish-github.py --push
```

Git의 GitHub 인증이 준비되어 있어야 한다. HTTPS 인증은 Git credential helper 또는 터미널의 인증 안내를 사용하고, 토큰을 코드·명령어 인수에 넣지 않는다. Python 3.12 이상을 사용한다.

스크립트는 실행 시점의 파일로 스냅샷을 다시 만든다. `.local/github-upload/checkout-*/`에 복제본과 생성한 커밋을 남긴다. 원격이 작업 도중 변경되거나 `main` 보호 규칙 때문에 push가 거절되면 그대로 중단하며 원격 이력을 덮어쓰지 않는다.

2026-12-04: 구현 빌드는 통과했다. 마지막 관련 계정·방·비딩 테스트 11건과 비딩 렌더링 6건이 통과했다. 전체 테스트 통과를 의미하지 않으며, 기존 정적 대국 예제의 수입 차례 불일치와 브라우저 실행 제한은 `development/faction-bidding.md`에 기록되어 있다. 에이전트 실행 환경에서는 `github.com` DNS 조회 실패로 Git 연결을 완료하지 못했다.

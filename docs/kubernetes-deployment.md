# Docker 이미지와 Kubernetes 배포

**로컬 Kubernetes에서만 실행할 때:** [로컬 배포 명령](../deploy/local/README.md)과 `deploy/local/gaia.yml`을 사용한다. `gaia.sh`가 로컬 이미지 빌드·적재·배포·관리자 생성·port-forward를 제공한다. 아래 레지스트리·HTTPS 절차는 외부 배포용이다.

Node 서버 하나가 `dist/` 정적 파일과 `/api/`를 같은 포트(3001)에서 제공한다. 루트 `Dockerfile`은 프런트엔드를 빌드한 뒤 서버 소스와 빌드 결과만 실행 단계로 복사한다. 런타임에는 Node 내장 TypeScript 실행을 사용하며 npm 패키지 설치가 필요 없다. 기본 이미지는 `node:22-bookworm-slim`이며 운영에서 검증한 digest를 `NODE_IMAGE` 빌드 인수로 고정할 수 있다.

`.dockerignore`는 필요한 소스·자산만 허용한다. 로컬 계정, 방, 모델, `.env`, Git 기록은 이미지에 포함하지 않는다. 기본 이미지는 사람 대국과 별도 모델 없는 기본 AI 탐색용이다. Python, PyTorch, Qdrant 의존성과 학습 모델은 포함하지 않으므로 `GAIA_AI_VALUE_MODEL` 또는 별도 경험 저장소를 사용하는 배포는 추가 이미지·모델 준비가 필요하다.

## 1. 이미지 빌드와 로컬 확인

프로젝트 루트에서 실행한다. Docker Engine 또는 Docker Desktop이 필요하다.

```sh
docker build --pull -t gaia-project-online:0.5.0 .
docker volume create gaia-data
docker run --rm -it --mount source=gaia-data,target=/data \
  gaia-project-online:0.5.0 \
  node --experimental-strip-types scripts/accounts-admin.ts --username admin
docker run --rm --name gaia -p 127.0.0.1:3001:3001 \
  --mount source=gaia-data,target=/data \
  -e PUBLIC_ORIGIN=http://localhost:3001 \
  gaia-project-online:0.5.0
```

`http://localhost:3001`에 접속해 로그인한다. 관리자 비밀번호는 터미널에서 두 번 입력한다. 이미지 빌드 인수, YAML, 명령줄에 비밀번호를 넣지 않는다. 볼륨을 유지하면 컨테이너를 다시 만들어도 계정·방이 남는다.

클러스터 노드의 CPU 아키텍처에 맞춰 빌드하고 레지스트리에 올린다. 다음 이름·태그는 실제 레지스트리와 변경별 고유 태그로 교체한다. Apple Silicon에서 amd64 노드로 배포할 때도 플랫폼을 명시한다.

```sh
docker login registry.example.com
docker buildx build --pull --platform linux/amd64,linux/arm64 \
  -t registry.example.com/gaia-project-online:0.5.0 --push .
```

## 2. 클러스터 설정

`deploy/k8s/kustomization.yaml`에서 다음 값을 변경한다.

- `images.newName`, `images.newTag`: 게시한 이미지 주소와 태그.
- `PUBLIC_ORIGIN`: 사용자가 접속할 정확한 HTTPS origin. 예: `https://game.example.org`. 경로나 끝 슬래시는 넣지 않는다. 비표준 포트를 쓰면 포함한다.
- `GAIA_AI_CONCURRENCY`: 기본 1. AI 대국 부하를 측정해 Deployment의 CPU·메모리와 함께 조정한다. 기본 자원값은 용량 보장이 아니다.

`storage.yaml`은 기본 StorageClass에 10Gi `ReadWriteOnce` PVC를 요청한다. 기본 클래스가 없는 클러스터에서는 `storageClassName`을 지정하거나 PV를 준비한다. 볼륨은 UID/GID 1000 쓰기와 `fsGroup`을 지원해야 한다. 사설 레지스트리라면 클러스터에 pull Secret을 준비하고 Deployment의 `spec.template.spec.imagePullSecrets`에 연결한다.

```sh
kubectl kustomize deploy/k8s
kubectl apply --dry-run=server -k deploy/k8s
kubectl apply -k deploy/k8s
kubectl -n gaia rollout status deployment/gaia --timeout=300s
kubectl -n gaia get pods,pvc,svc
kubectl -n gaia logs deployment/gaia
```

새 namespace를 포함한 첫 server dry-run에서는 아직 namespace가 없어서 오류가 날 수 있다. 이 경우 먼저 `kubectl apply -f deploy/k8s/namespace.yaml`을 실행한 뒤 다시 검증한다.

## 3. 최초 관리자 생성

```sh
kubectl -n gaia exec -it deployment/gaia -- \
  node --experimental-strip-types scripts/accounts-admin.ts --username admin
```

Pod와 같은 환경변수·PVC를 사용하므로 `/data/accounts.json`에 저장된다. 서버는 다음 로그인 때 계정을 읽어 재시작이 필요 없다. 준비 상태 검사는 관리자 생성 전에도 통과한다. 관리자 계정이 없으면 로그인 API는 기존 동작대로 503을 반환한다. 자세한 계정 발급 흐름은 [계정 운영 문서](accounts-and-deployment.md)를 따른다.

## 4. HTTPS 연결

기본 Kustomize 구성은 ClusterIP Service까지만 배포한다. 클러스터에서 사용하는 Ingress controller, DNS와 TLS 인증서를 준비하고 `deploy/k8s/ingress.example.yaml`의 `ingressClassName`, 두 곳의 도메인, TLS Secret 이름을 수정한다. `nginx`는 예시 클래스 이름이며 controller 설치를 포함하지 않는다. HTTP에서 HTTPS로의 리디렉션과 로그인 요청 제한은 사용하는 controller에서 설정한다.

```sh
kubectl -n gaia create secret tls gaia-tls \
  --cert=/path/to/fullchain.pem --key=/path/to/privkey.pem
kubectl apply -f deploy/k8s/ingress.example.yaml
curl --fail https://gaia.example.com/index.html
```

인증서를 자동 발급하는 기존 클러스터라면 그 방식으로 TLS Secret을 준비한다. `/`와 `/api/`는 경로를 변경하지 않고 같은 Service로 전달한다. HTTPS `PUBLIC_ORIGIN`에서는 Secure 쿠키를 쓰므로 HTTP port-forward로 로그인할 수 없다. HTTP 로컬 확인이 필요하면 별도 테스트 배포의 origin을 `http://localhost:3001`로 바꾸고 `kubectl -n gaia port-forward service/gaia 3001:80`을 사용한다.

## 저장·업데이트·복구

| 경로 | 내용 |
| --- | --- |
| `/data/accounts.json` | 계정과 비밀번호 해시 |
| `/data/rooms.json` | 방과 전체 게임 상태 |
| `/data/completed-states/` | 완료 AI 대국 상태 |
| `/data/human-games/` | 사람+AI 대국 기록 |
| `/data/ai/` | 선택적 AI 데이터 저장소 |

현재 서버는 JSON 파일과 메모리 세션을 사용하므로 **replicas는 반드시 1**로 유지한다. HPA와 여러 Deployment가 같은 PVC를 쓰는 구성은 지원하지 않는다. `Recreate`는 업데이트 시 기존 Pod가 끝난 뒤 새 Pod를 띄우므로 짧은 중단이 생긴다. ReadWriteOnce 자체가 단일 프로세스 쓰기를 보장하는 잠금은 아니다. Pod를 강제 삭제해 이전 프로세스가 살아 있는 상태로 대체 Pod를 만들지 않는다.

변경마다 새 이미지 태그를 게시하고 `kustomization.yaml`의 태그를 바꿔 `kubectl apply -k deploy/k8s`를 실행한다. origin·AI 설정 변경도 ConfigMap 이름 해시가 바뀌어 Pod를 교체한다. 재시작 후 사용자는 다시 로그인하고 방 코드로 기존 좌석에 재참가한다. 서버가 확정해 저장한 상태는 유지되며 진행 중인 요청·AI 계산의 무중단 완료를 보장하지 않는다.

백업은 Deployment를 0으로 내려 모든 Pod가 종료된 것을 확인한 뒤 PVC 스냅샷이나 스토리지 백업으로 `/data` 전체를 보관하고 다시 1로 올린다. 복원도 서버가 멈춘 상태에서 수행하며 파일 소유권(1000:1000)과 계정 파일 권한(0600)을 유지한다. 백업은 비공개로 보관한다. `kubectl delete -k deploy/k8s`는 PVC·namespace도 삭제하므로 업데이트 명령으로 사용하지 않는다. 실제 데이터 보존 여부는 스토리지 reclaim policy에 따라 달라진다.

## 검증 범위

준비 상태·시작·생존 검사는 인증 없이 `/index.html`을 확인한다. 이는 Node HTTP 응답과 프런트엔드 파일 존재 검사이며 계정 유무, PVC 쓰기, 외부 모델 작동 검사는 아니다. 배포 후 로그인 → 계정 발급 → 방 생성 → Pod 재시작 → 재로그인·방 재참가를 별도로 확인한다.

작성 환경에서는 프런트엔드 빌드와 기존 계정·방 서버 테스트, YAML 파싱을 확인했다. Docker와 kubectl이 설치되어 있지 않아 실제 컨테이너 빌드·이미지 실행·Kubernetes API 검증·TLS 접속은 수행하지 않았다.

구성 참고: [Docker 다단계 빌드](https://docs.docker.com/build/building/multi-stage/), [Node 공식 이미지](https://hub.docker.com/_/node), [Kubernetes Deployment 전략](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/).

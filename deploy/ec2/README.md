# EC2 운영·개발 분리

하나의 EC2에서 서로 다른 서비스·배포 폴더·환경파일로 실행한다.
개발은 변경 내용을 검증하는 서버이며, Vite 개발 서버 대신 빌드한 Node 앱을 실행한다.

| 항목         | 운영                            | 개발                                        |
| ------------ | ------------------------------- | ------------------------------------------- |
| 접속 주소    | https://maonai.co.kr            | https://dev.maonai.co.kr                    |
| 배포 브랜치  | `main`                          | `dev`                                       |
| Nginx → Node | 운영 도메인 `443` → `127.0.0.1:3000` | 개발 도메인 `443` → `127.0.0.1:3001`    |
| 서비스       | `majungmul-prod`                | `majungmul-dev`                             |
| 환경파일     | `/etc/majungmul/.env`           | `/etc/majungmul/.env_dev`                   |
| 현재 배포    | `/srv/majungmul/prod/current`   | `/srv/majungmul/dev/current`                |
| 배포 이력    | `/srv/majungmul/prod/releases/` | `/srv/majungmul/dev/releases/`              |
| DB 이름      | `majungmul`                     | `majungmul_dev`                             |

서버 접속: `ec2-user@ec2-16-208-56-91.ap-northeast-3.compute.amazonaws.com`.
Amazon Linux 2023, Node.js 22, Nginx를 사용한다. 개발 HTTPS는 2026-12-05에 활성화했다.

## 도메인 HTTPS 연결

카페24의 `maonai.co.kr`, `www.maonai.co.kr`, `dev.maonai.co.kr` A 레코드는 모두
`16.208.56.91`을 가리킨다. `nginx-domains.conf`는 도메인 이름으로 운영·개발 앱을
구분하며, HTTP는 각 HTTPS 주소로, `www`는 기본 운영 도메인으로 리다이렉트한다.
개발에는 검색 제외 헤더를 유지한다. 기존 IP의 운영 HTTP와 개발 8080·8443도 유지한다.
환경파일·DB·앱 배포 버전은 도메인 설정과 독립적이다.

EC2 보안 그룹에서 TCP 80·443을 허용한다. 아래 파일들을 같은 준비 디렉터리에 복사한
뒤 EC2에서 설치한다. 키와 인증서는 저장소에 넣지 않는다.

```sh
# enable-domains-https.sh, nginx-domains.conf,
# majungmul-certbot-renew.service, certbot-reload-nginx.sh를 함께 준비
sudo bash /path/to/prepared/enable-domains-https.sh
```

설치 스크립트는 기존 ACME 계정과 HTTP webroot를 사용해 세 도메인의 인증서를
`/etc/letsencrypt/live/maonai.co.kr/`에 발급한다. 기존 IP 인증서는 유지한다.
이후 `/etc/nginx/conf.d/majungmul-domains.conf`를 설치하고 `nginx -t`, HTTPS 응답의
운영·개발 헤더 검사를 수행한다. 실패하면 이전 설정으로 복구하며 백업은
`/etc/majungmul/domain-backup.*`에 보관한다. 앱 재시작은 필요 없다.

기존 `majungmul-certbot-renew.timer`는 IP와 도메인 인증서를 모두 확인하고,
갱신 후 Nginx를 재로드한다. HTTP ACME 경로는 HTTPS 리다이렉트에서 제외한다.

```sh
sudo /opt/majungmul-certbot/bin/certbot renew --cert-name maonai.co.kr --dry-run --run-deploy-hooks
curl -I https://maonai.co.kr
curl -I https://dev.maonai.co.kr
```

S3 브라우저 업로드 CORS의 기존 허용 주소에 `https://maonai.co.kr`,
`https://dev.maonai.co.kr`을 추가한다. 서버 SNS 발행은 요청 도메인을 사용한다.
별도 PC 실행기를 사용할 경우 `SNS_APP_ORIGINS`에 새 HTTPS 주소를 추가한다.
IP 주소와 새 도메인은 브라우저 저장소·로그인이 별개이므로 새 주소에서 다시 로그인한다.
무료사용 자료는 기존 IP의 브라우저 저장소에 남으며 자동 이동하지 않는다.

## 환경파일

최초 분리 시 서버에 두 파일을 생성했다. 운영 DB 설정은 기존
`/etc/majungmul/env`에서 보존하고, 개발에는 별도 DB와 제한된 계정을 설정했다.
기존 AI 키를 두 환경에 등록했으므로 초기 API 사용량은 같은 공급자 계정에 청구된다.
별도 API 예산이 필요하면 개발 파일의 키만 별도 프로젝트 키로 교체한다.

환경파일은 Git과 배포 압축 파일에 들어가지 않는다. 배포 폴더 밖에 있으므로
매번 복사할 필요가 없다. 새 서버를 만들 때는 안전한 경로로 한 번 생성해야 한다.
파일 권한은 `root:root`, `0600`으로 유지한다.

```sh
# 서버에서 개발 설정 변경
sudoedit /etc/majungmul/.env_dev
sudo systemctl restart majungmul-dev

# 서버에서 운영 설정 변경
sudoedit /etc/majungmul/.env
sudo systemctl restart majungmul-prod
```

로컬 `npm run dev`와 `npm run ai:models`는 프로젝트 루트의 `.env_dev`를 사용한다.
`.env_dev`가 없더라도 운영 `.env`의 서버 키를 대신 읽지 않는다.
로컬 개발 파일도 최초 분리 시 생성했으며, 기존 로컬 `.env`는 보존했다.
서버 DB 비밀번호를 로컬 파일에 복사하지 않는다.
설정 항목은 [AI 연결 안내](../../docs/ai-integration.md)를 참고한다.

같은 개발 DB의 SNS 계정을 사용하려면 로컬 `.env_dev`와 서버 개발 환경의
`CHANNEL_CREDENTIAL_KEY`가 같아야 한다. 기존 키를 안전하게 전달하고 값은 로그나
Git에 남기지 않는다. 서로 다른 키를 새로 만들면 저장된 계정을 복호화할 수 없다.

서버에서는 systemd가 지정된 파일을 읽는다. 두 앱 모두 `NODE_ENV=production`이며
`APP_ENV=prod` / `APP_ENV=dev`로 환경을 구분한다. 화면에는 환경 안내 배너를 표시하지 않는다.
응답의 `X-Majungmul-Environment` 헤더로 환경을 확인할 수 있다.
포트와 환경 이름은 서비스 실행 명령이 고정한다.

## 데이터와 접근 분리

- 초기 분리에서는 운영의 기존 `00c809e` 배포본을 그대로 보존했다. 개발에는 최신 AI 기능을 배포했다.
- 로그인한 계정의 가게 정보·게시물·자료함은 RDS에 저장된다. 로그인 전 예시 둘러보기는 브라우저에만 남는다.
- 개발 DB는 운영 데이터를 복사하지 않은 별도 DB `majungmul_dev`다. 개발 DB 계정에는 운영 테이블 접근 권한이 없다.
- 도메인 접속에서는 운영·개발의 호스트별 쿠키가 분리된다. 기존 IP 접속의 쿠키는
  포트별로 격리되지 않아 한쪽에 로그인하면 다른 쪽 세션 쿠키가 바뀔 수 있다.
- 개발 `8080`은 다른 네트워크에서도 접속할 수 있도록 보안 그룹에서 `0.0.0.0/0`을 허용한다.
  Nginx에는 별도 접속 IP 제한을 두지 않는다.
  Node `3000` / `3001` 포트는 외부에 개방하지 않는다.
- 개발 서비스는 CPU 50%, 메모리 상한 384MiB를 적용했다. 서버 장애와 총 자원은 공유한다.

개발 접속 범위는 EC2 보안 그룹 `sg-0aa14f9518f64bca0`의 TCP 8080 규칙으로 관리한다.
다시 특정 IP로 제한하려면 이 규칙의 소스를 해당 IP(`/32`)로 변경한다.
기존 `/etc/nginx/majungmul-dev-allow.conf`는 더 이상 포함하지 않는다.
보안 그룹을 열어도 이 파일의 `deny all` 때문에 403이 발생하던 중복 제한을 제거했다.

## 개발과 배포 순서

`로컬 작업 브랜치에서 개발 → 로컬 검증 → dev 머지·푸시 → 개발서버 배포`를 사용한다.
서버의 배포 파일을 직접 수정하지 않는다. 운영 `main` 배포는 별도로 진행한다.

```sh
# 최초 의존성 설치
npm ci
npm --prefix tools/sns-connector ci

# 현재 작업 브랜치: 서버와 같은 네이버 발행 경로로 로컬 개발
npm run dev
# http://localhost:5180/?mode=guest
```

기본 `npm run dev`는 Vite와 `remote-server.mjs`를 함께 실행하며, EC2와 같은
`RemoteBrowser`·서버 API·인증 화면 전달 코드를 사용한다. 추가 인증이 필요하면
앱 안에 네이버 인증 화면이 표시된다. `npm run dev:server`도 같은 동작의 별칭이다.
다른 SNS의 PC 연결에 사용하는 `npm run sns:connector`는 별도로 유지한다.
같은 코드라도 로컬 macOS와 EC2 Linux의 운영체제·접속 IP·Chrome 로그인 세션은
다르므로, 로컬 인증 성공이 실제 네이버의 서버 인증 성공을 보장하지 않는다.

로컬 기본 포트는 앱 `5180`, 작업자 `43128`이며, 필요하면
`MAJUNGMUL_DEV_PORT` / `MAJUNGMUL_DEV_WORKER_PORT`로 변경한다.
`npm run dev -- --port 5182 --strictPort`처럼 앱 포트를 지정할 수도 있다.
사용 중인 포트이면
다른 실행기에 연결하지 않고 종료한다. 작업자 비밀값은 최초 실행 시
`~/.majungmul-sns-dev-server/worker-secret`에 권한 `0600`으로 생성하고 재사용한다.
두 프로세스의 환경으로 전달하며 `.env_dev`를 수정하거나 비밀값을 출력하지 않는다.
로컬 작업자 데이터는 같은 디렉터리(권한 `0700`)에 별도 저장한다.
`Ctrl+C`로 두 프로세스를 종료한다.

macOS/Linux 로컬에서는 인증 시간 초과 등으로 SNS 작업자가 종료돼도 웹 앱은 유지한다.
기존 작업자의 Chrome 프로세스를 정리한 뒤 작업자만 재시작하며, 반복 실패 시
재시작 간격을 최대 30초까지 늘린다. 실패·중단된 게시물을 자동으로 다시 발행하지 않는다.
복구 중에는 SNS 요청에 잠시 연결 오류가 표시될 수 있지만 앱과 입력 내용은 유지된다.

### 네이버 인증 클릭 비교

기존 로컬 발행 작업이 끝난 뒤 개발 프로세스를 종료하고 다음 명령으로 시작한다.

```sh
npm run dev:auth-compare
# 같은 http://localhost:5180/?mode=guest — 서버 방식 + 실제 Chrome 창 표시

# 비교가 끝난 뒤 기본 동작으로 돌아갈 때
# Ctrl+C
npm run dev
```

비교 모드는 서버와 같은 `RemoteBrowser`·인증 API·입력 전달 경로를 사용하며,
Chrome 시작 옵션만 창 표시로 바꾼다. 로그인부터 작업 종료까지 같은 브라우저를
유지하므로 진행 중인 CAPTCHA·2차 인증을 다시 시작하지 않는다. 이 모드에서는
글쓰기·발행 단계에도 창이 유지된다. **인증이 완료되면 요청한 글의 공개 발행이
자동으로 이어진다.** 진단 명령 자체는 로그인이나 발행을 시작하지 않는다.

인스타그램·스레드·페이스북·유튜브도 비교 모드에서 실제 Chrome 창을 표시한다.
앱 화면이 반응하지 않으면 열린 같은 Chrome에서 사용자가 직접 인증을 진행한다.
SNS의 직접 클릭과 네트워크 응답은 아래 네이버 전용 진단 파일에 기록되지 않는다.
SNS 앱 전달 로그에는 다음·확인·기타 버튼 분류, 비활성 상태, 클릭 관찰 여부만 남는다.
직접 Chrome에서 성공해도 EC2의 헤드리스 인증 성공으로 간주하지 않는다.

사용자가 앱에서 인증 내용을 입력하고 **네이버 확인**을 한 번 누른 뒤 반응을 확인한다.
반응이 없으면 앱 요청이 끝난 후, 열린 같은 Chrome 화면에서 직접 확인 버튼을 누른다.
두 경로를 동시에 조작하지 않는다. 직접 클릭이 먼저 성공하면 앱 경로를 비교할 수 없으므로
앱 경로부터 확인한다. CAPTCHA 답이나 OTP는 사용자가 직접 입력한다.

진단은 `~/.majungmul-sns-dev-server/auth-comparison-<시각>.jsonl`에 `0600` 권한으로 남는다.
앱 요청 중 이벤트(`source: app`)와 그 밖의 직접 브라우저 이벤트(`source: browser`),
네이버 로그인 요청·응답의 종류와 HTTP 상태, 페이지 이동 분류, 로그인 단계,
`editor_ready`를 구분한다. 입력값·화면·URL·쿠키·요청/응답 본문은 기록하지 않는다.
앱 요청과 동시에 물리 클릭을 하면 `app`으로 기록될 수 있어 순서대로 비교해야 한다.
HTTP 200이나 클릭 이벤트만으로 인증 성공을 판단하지 않으며, `editor_ready`는 실제 편집기
확인 뒤에만 기록한다. 각 작업의 진단 기록은 최대 250건이다.

헤드리스 기준 기록은 `npm run dev:auth-trace`로 수집할 수 있다. 두 명령 모두 작업자
재시작 후에도 해당 모드를 유지하며, 기본 `npm run dev`는 진단을 끈다.
개발·운영 서버에서는 명시적으로 `SNS_WORKER_AUTH_DIAGNOSTICS`를 설정하지 않으면
기존 헤드리스 동작을 유지한다. 이번 비교 기능은 EC2에 Xvfb를 설치하거나 창 표시 모드를
활성화하지 않는다. 로컬 비교 결과로 원인을 좁힌 후 서버 실행 방식 변경 여부를 결정한다.

```sh
# 변경 파일을 검토하고 작업 브랜치에 커밋한 후 실행
MAJUNGMUL_SSH_KEY=/path/to/key.pem npm run release:dev
```

이 명령은 다음 순서로 동작한다.

1. 작업 브랜치의 커밋 여부와 원격 `dev`를 확인한다.
2. 로컬 `dev`에 작업을 통합하고, 커밋 전 `npm run verify:dev`를 실행한다.
3. 웹 테스트·타입 검사·SNS 테스트·실제 Chrome의 가상 인증 화면 검사가 모두 통과하면 머지 커밋을 만들고 두 브랜치를 푸시한다.
4. 검증된 동일 파일 트리만 빌드해 개발서버에 배포하고 앱과 SNS 작업자의 상태를 확인한다.
5. 성공 또는 실패 후 원래 작업 브랜치로 돌아온다. 검증 실패 시 미완료 머지를 취소하고 `dev`를 푸시하지 않는다.

검증 결과 재사용은 이 실행에서 확인한 정확한 파일 트리에 한정한다.
실제 네이버 로그인·추가 인증·공개 발행은 자동 검증에 포함되지 않는다.
실제 미디어 합성 테스트는 기본 검증에서 제외하며 별도 실행 옵션이 필요하다.
영상 렌더링은 `SHORTS_RENDER_FIXTURE`, 음악 합성은 `SHORTS_AUDIO_FIXTURE`가 `1`일 때만 실행된다.
인증이나 발행 작업이 진행 중이면 배포를 중단하며, 완료 후 같은 명령을 다시 실행한다.
배포만 실패했다면 Git의 머지는 보존된다. 원인을 해결한 뒤 재배포한다.

## 기존 dev 커밋 재배포

로컬에서 테스트와 빌드를 수행하고 `.output/`만 전송한다.
배포 명령은 브랜치·커밋되지 않은 변경·최신 원격 브랜치와의 일치를 검사하며, 해당 환경만 재시작한다.
시작 또는 HTTP 상태 확인이 실패하면 이전 배포본으로 되돌린다.

```sh
# 로컬: 개발 배포
git switch dev
git pull --ff-only origin dev
MAJUNGMUL_SSH_KEY=/path/to/key.pem npm run deploy:dev

# 로컬: 검증된 변경을 main에 반영한 후 운영 배포
git switch main
MAJUNGMUL_SSH_KEY=/path/to/key.pem bash deploy/ec2/deploy.sh prod
```

각 서버 릴리스의 `release.json`에는 배포 환경, 브랜치, 전체 커밋 ID, 파일 트리 ID,
빌드 시간이 기록된다. 환경파일과 API 키는 포함하지 않는다.

### 서버 쇼츠 합성 준비

Node 빌드는 `@napi-rs/canvas`를 사용한다. `build:ec2`는 빌드한 PC의 전용 네이티브 패키지를
런타임 의존성 목록에서 제외하고, 배포 스크립트는 새 릴리스 디렉터리에서 서버 OS/CPU에 맞는
바이너리를 설치한다. 실행 중인 릴리스를 바꾸기 전에 canvas, 한글 글꼴, FFmpeg의
libx264/AAC 인코더를 확인하며 실패하면 전환하지 않는다.

FFmpeg는 서버 PATH에 미리 설치해야 한다. 개발서버의 Amazon Linux 패키지 저장소에 없는 경우
사용한 설치 명령은 다음과 같다. 이미 FFmpeg가 있으면 기존 경로와 인코더 지원을 먼저 확인한다.

```sh
sudo mkdir -p /opt/majungmul-tools/ffmpeg-5.3.0
sudo npm --prefix /opt/majungmul-tools/ffmpeg-5.3.0 install --save-exact --no-audit --no-fund ffmpeg-static@5.3.0
sudo ln -s /opt/majungmul-tools/ffmpeg-5.3.0/node_modules/ffmpeg-static/ffmpeg /usr/local/bin/ffmpeg
ffmpeg -hide_banner -encoders
```

작업 데이터는 기존 서비스 `StateDirectory`의 `mj-shorts-v1` 아래에 저장해 릴리스 교체와 분리한다.
실제 SNS 게시 및 유료 생성 검증은 배포 상태 검사에 포함하지 않는다.

이 스크립트 자체도 운영에 사용할 `main`에 반영되어 있어야 한다.
`main` 반영 및 운영 버전 교체는 이번 환경 분리와 별도로 수행한다.
스크립트는 환경파일·Nginx·systemd 설정을 덮어쓰지 않는다.
그 설정을 변경한 경우 아래 서버 경로에 해당 파일을 설치하고 검증한다.

| 저장소 파일              | 서버 설치 경로                               |
| ------------------------ | -------------------------------------------- |
| `majungmul-prod.service` | `/etc/systemd/system/majungmul-prod.service` |
| `majungmul-dev.service`  | `/etc/systemd/system/majungmul-dev.service`  |
| `nginx.conf`             | `/etc/nginx/conf.d/majungmul.conf`           |
| `nginx-dev.conf`         | `/etc/nginx/conf.d/majungmul-dev.conf`       |

서비스 변경 시 `sudo systemctl daemon-reload` 후 해당 서비스만 재시작한다.
Nginx 변경 시 `sudo nginx -t` 성공 후 `sudo systemctl reload nginx`를 실행한다.
두 앱과 Nginx는 부팅 시 자동 시작한다.

## 상태 확인과 롤백

개발 HTTPS 추가 설정은 `nginx-dev-https.conf`에 있습니다. 서버에는 활성 설정 경로가 아닌 `/etc/majungmul/nginx-dev-https.conf.pending`으로 준비하고, `enable-dev-https.sh`를 `/usr/local/sbin/majungmul-enable-dev-https`에 설치합니다. 이 단계는 인증서를 발급하거나 보안그룹을 수정하지 않습니다.

IP 인증서(`/etc/letsencrypt/live/16.208.56.91/fullchain.pem`, `privkey.pem`)가 준비된 뒤 서버에서 `sudo /usr/local/sbin/majungmul-enable-dev-https`를 실행합니다. 스크립트는 IP·유효기간·키 일치 여부를 확인하고 Nginx 검사와 로컬 HTTPS/DB 요청이 성공할 때 적용을 완료합니다. 실패하면 이전 HTTPS 설정으로 복구합니다. 인증서가 없으면 설정을 변경하지 않고 종료합니다. 외부 접속에는 AWS TCP 8443 허용도 필요하며, 인증서 자동 갱신과 갱신 후 Nginx 재로드는 인증서 설정 단계에서 구성해야 합니다.

개발 HTTPS는 `https://16.208.56.91:8443` → `127.0.0.1:3001`로 연결합니다. 기존 HTTP 앱 연결은 유지하며, 같은 IP의 운영 HTTP 접속에 영향을 주는 HSTS는 추가하지 않습니다. 네이버는 아래 서버 발행을 사용합니다. 그 외 SNS의 PC 실행기 방식은 `npm run sns:connector:dev`와 HTTPS 사이트의 로컬 접근 권한을 사용합니다.

2026-12-05에 Let's Encrypt의 IP 인증서를 발급하고 HTTPS를 활성화했습니다. Certbot 5.10.0은 Python 3.11 전용 환경인 `/opt/majungmul-certbot`에 설치했습니다. 발급 키와 ACME 계정은 서버의 `/etc/letsencrypt`에만 있으며 저장소·배포 압축에 포함하지 않습니다.

IP 인증서는 `shortlived` 프로필을 사용합니다. `majungmul-certbot-renew.timer`가 매일 00·06·12·18시(서버 시간)에 최대 30분의 무작위 지연을 두고 갱신 필요 여부를 확인합니다. 갱신할 시점이면 자동 발급하고, `/etc/letsencrypt/renewal-hooks/deploy/majungmul-nginx-reload`가 Nginx 설정 검사 후 새 인증서를 반영합니다. 타이머는 재부팅 후에도 자동 시작합니다.

HTTP-01 검증을 위해 운영 80 포트의 서버 블록에 `/etc/nginx/snippets/majungmul-acme.conf`를 포함했습니다. 이 경로만 `/var/www/letsencrypt`에서 응답하고 다른 운영 요청은 기존 앱으로 전달합니다. 자동 갱신에 사용되므로 80 포트와 `/.well-known/acme-challenge/`의 외부 접근을 유지해야 합니다.

| 저장소 파일                       | 서버 설치 경로                                                 |
| --------------------------------- | -------------------------------------------------------------- |
| `nginx-acme.conf`                 | `/etc/nginx/snippets/majungmul-acme.conf`                      |
| `nginx-dev-https.conf`            | `/etc/nginx/conf.d/majungmul-dev-https.conf`                   |
| `majungmul-certbot-renew.service` | `/etc/systemd/system/majungmul-certbot-renew.service`          |
| `majungmul-certbot-renew.timer`   | `/etc/systemd/system/majungmul-certbot-renew.timer`            |
| `certbot-reload-nginx.sh`         | `/etc/letsencrypt/renewal-hooks/deploy/majungmul-nginx-reload` |

```sh
sudo systemctl status majungmul-certbot-renew.timer
sudo journalctl -u majungmul-certbot-renew.service -n 30 --no-pager
sudo /opt/majungmul-certbot/bin/certbot renew --cert-name 16.208.56.91 --dry-run --run-deploy-hooks
sudo openssl x509 -in /etc/letsencrypt/live/16.208.56.91/fullchain.pem -noout -dates
```

```sh
sudo systemctl status majungmul-prod majungmul-dev nginx
sudo journalctl -u majungmul-dev -n 100 --no-pager
sudo tail -n 100 /var/log/nginx/majungmul-dev.error.log
readlink -f /srv/majungmul/dev/current
curl --fail http://127.0.0.1:3000/ -o /dev/null
curl --fail http://127.0.0.1:3001/ -o /dev/null
```

## RDS (PostgreSQL)

엔드포인트 예: `majungmuldb.cav6wiwhibh6.ap-northeast-3.rds.amazonaws.com:5432`

스키마는 환경별 데이터베이스에 **테이블 소유자 계정으로 배포 전에** 적용한다.
운영은 `majungmul`, 개발은 `majungmul_dev`다. 회원 권한 조회·가게 저장·관리자 API는
스키마를 변경하지 않으며, 실행용 DB 계정에 테이블 소유권을 부여할 필요가 없다.

```sh
sudo dnf install -y postgresql15
export DATABASE_URL='postgresql://USER:PASSWORD@majungmuldb.cav6wiwhibh6.ap-northeast-3.rds.amazonaws.com:5432/majungmul_dev?sslmode=require'
psql "$DATABASE_URL" -f deploy/rds/schema.sql
```

로그인·회원가입·가게 상태·자료함은 로그인한 계정의 RDS에 저장된다.

- 운영 `/etc/majungmul/.env` → 데이터베이스 `majungmul`
- 개발 `/etc/majungmul/.env_dev` → 데이터베이스 `majungmul_dev`

로컬 개발은 RDS가 private이라 EC2로 SSH 터널이 필요하다. `deploy/rds/local-tunnel.ps1` 참고. 로컬 `DATABASE_URL`의 데이터베이스 이름은 `majungmul_dev`다.

앱을 재배포한 뒤 `/api/health/db` 가 `{"ok":true}` 인지 확인한다.

수동 롤백은 해당 환경의 `current` 링크를 이전 `releases/<배포 ID>`로 바꾸고
그 환경의 서비스만 재시작한다. 운영과 개발의 링크를 함께 바꾸지 않는다.
최초 분리 전 설정 백업은 `/srv/majungmul/backups/`에 보관한다.
기존 `majungmul.service`, `/srv/majungmul/current`, `/etc/majungmul/env`는
이전 구조 복구를 위해 남겨두었으며, 기존 서비스는 중지·비활성화했다.
저장소의 `majungmul.service` 역시 이전 구조의 참고 파일이다.


## 네이버 서버 발행 (개발)

네이버·인스타그램·스레드·페이스북 페이지·유튜브 쇼츠는 휴대폰에서도 PC 없이 발행하도록 `majungmul-sns-dev.service`를 별도 실행합니다. 운영 서비스에는 적용하지 않습니다. Chrome과 한국어 글꼴, 전용 OS 계정이 필요합니다.

초기 설치는 `setup-sns-worker-dev.sh`와 `majungmul-sns-dev.service`를 서버로 복사한 뒤 실행합니다.

```sh
sudo bash /tmp/setup-sns-worker-dev.sh /tmp/majungmul-sns-dev.service
```

설치 스크립트가 `/etc/majungmul/.env_dev`에 `SNS_WORKER_URL=http://127.0.0.1:43128`과 임의의 `SNS_WORKER_SECRET`을 추가하고, 같은 비밀값을 `/etc/majungmul/sns-dev.env`에 0600으로 저장합니다. 기존 키는 재실행해도 유지합니다. 비밀값은 저장소나 프런트엔드에 넣지 않습니다. 새 외부 포트나 보안그룹 변경은 필요하지 않습니다.

그다음 `dev` 브랜치에서 기존 `deploy.sh dev`를 실행합니다. 앱과 `tools/sns-connector`의 작업자 코드를 같은 릴리스에 넣고 서버에서 고정된 lockfile로 의존성을 설치합니다. 네 채널의 영상 검사 도구도 worker의 고정 의존성으로 설치합니다. 개발 Nginx 설정을 함께 배포하여 `/api/sns/social`에만 100MB 스트리밍 업로드를 허용합니다. 기존 Nginx 설정은 릴리스의 `deploy/previous-*`에 보관하고 설정 검사나 앱 상태 확인이 실패하면 복구합니다. 작업 중인 공개 발행이나 영상 전송이 있으면 배포를 중단합니다. 작업자 준비 상태와 앱 응답을 확인하며 실패 시 이전 릴리스로 돌아갑니다.

```sh
sudo systemctl status majungmul-sns-dev majungmul-dev
sudo journalctl -u majungmul-sns-dev -n 30 --no-pager
```

작업자는 loopback 43128에서만 수신하고 앱의 공유 비밀키와 검증된 사용자 식별자를 요구합니다. Chrome은 전용 계정으로 샌드박스를 활성화한 채 실행합니다. 시스템 서비스의 메모리 상한은 512MB(400MB부터 회수), 스왑 상한은 512MB, 동시 작업은 1건이며 작업 종료 때 Chrome을 정리합니다. 회원 데이터는 `/var/lib/majungmul-sns-dev`, 드라이버 캐시는 `/var/cache/majungmul-sns-dev`에 둡니다. 무료사용 비밀번호와 인증 입력·화면은 저장하지 않습니다. 회원 로그인 정보는 동의 시 서버 디스크에 암호화하여 저장하므로 이 데이터 디렉터리의 권한과 백업도 함께 보호해야 합니다.

서버 인증 입력 회귀 테스트는 `SNS_BROWSER_TEST=1 node --test tools/sns-connector/test/remote.test.mjs`입니다. 로컬 가상 로그인 화면으로 클릭·입력·인증 후 재개를 확인하며 실제 네이버 게시물은 만들지 않습니다. 네이버의 계정별 보안 확인 및 실제 공개 발행 성공 여부는 사용자 계정으로 추가 확인해야 합니다.


### 429 대기 고착 방지

2026-12-06에 `remote-watchdog.mjs`의 단계별 제한과 OS watchdog을 추가했습니다. 작업자 서비스가 응답하지 않으면 기존 브라우저까지 종료하고 재시작합니다. 실제 발행 시작 후 결과가 불명확한 글은 다시 보내지 않습니다. 자세한 제한과 사용자 화면 동작은 [실행기 문서](../../tools/sns-connector/README.md#서버-발행-자동-복구)를 확인하세요.

메모리 약 1GB인 서버에는 `enable-sns-swap.sh`를 복사하여 `sudo bash /tmp/enable-sns-swap.sh`로 1GiB 스왑을 추가했습니다. 파일은 `/var/lib/majungmul-sns.swap`(root 0600)이며 `/etc/fstab`에 등록합니다. 기존 스왑과 전역 VM 설정은 변경하지 않습니다. 이는 일시적인 메모리 압박에 대한 여유 공간이며 동시 Chrome 수를 늘리는 용도는 아닙니다.

`deploy.sh dev`는 해당 릴리스의 작업자 systemd 설정도 함께 설치하고, 배포 실패 시 이전 설정과 코드를 함께 복구합니다. 코드와 서비스 설정을 따로 되돌리면 예전 작업자가 새 watchdog 알림을 보내지 못할 수 있으므로 함께 관리하세요.

```sh
sudo systemctl show majungmul-sns-dev -p ActiveState -p NRestarts -p WatchdogUSec -p WatchdogTimestamp -p MemoryCurrent
sudo cat /sys/fs/cgroup/system.slice/majungmul-sns-dev.service/memory.events
free -m
```

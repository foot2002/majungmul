# 공식 SNS 계정 연결과 게시

Instagram, Threads, Facebook 페이지, YouTube는 `올리기`에서 공식 OAuth 로그인 후 서버 API로 공개 게시한다. 사용자는 SNS 비밀번호나 API 키를 마중물에 입력하지 않는다. 최초 연결이나 플랫폼이 요구하는 재인증은 공식 사이트에서 직접 진행한다. 보안 인증이 다시 나오지 않는다는 보장은 없다.

네이버의 기존 연결 경로는 별도이며, 이 변경으로 네이버 인증 방식을 전환하지 않는다. 예시 모드만 시연을 사용한다. 실제 무료·회원 사용에서는 API 성공 응답과 게시물 주소를 확인해야 `게시 완료`로 표시한다.

## 운영자가 한 번 설정할 정보

`.env_dev`는 개발, `.env`는 운영 설정이다. 서버에서는 각각 `/etc/majungmul/.env_dev`, `/etc/majungmul/.env`를 사용한다. 아래 값은 예시이며 실제 시크릿을 Git에 커밋하지 않는다. 일반 이용자는 이 설정을 할 필요가 없다.

```dotenv
# 개발서버. 운영은 https://maonai.co.kr, 로컬은 http://localhost:5180
SNS_OAUTH_ORIGIN=https://dev.maonai.co.kr
SNS_GRAPH_VERSION=v27.0

# Instagram Unified Login: Meta 앱 ID / Secret + Instagram 로그인 구성 ID
# 같은 Meta 앱을 사용하면 Facebook의 앱 ID / Secret과 같다.
INSTAGRAM_CLIENT_ID=
INSTAGRAM_CLIENT_SECRET=
INSTAGRAM_CONFIG_ID=
INSTAGRAM_WEBHOOK_VERIFY_TOKEN=
# Threads 앱의 ID / Secret
THREADS_CLIENT_ID=
THREADS_CLIENT_SECRET=
# Facebook Login / Pages API 앱의 ID / Secret
FACEBOOK_CLIENT_ID=
FACEBOOK_CLIENT_SECRET=
# Google Cloud 웹 애플리케이션 OAuth 클라이언트
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# 기존 암호화 키를 유지한다. 변경하면 저장된 계정 연결을 읽을 수 없다.
CHANNEL_CREDENTIAL_KEY=
AWS_REGION=ap-northeast-3
S3_MEDIA_BUCKET=majungmul-s3-243601707067-ap-northeast-3-an
# EC2 인스턴스 역할을 쓰는 경우
S3_USE_INSTANCE_ROLE=1
```

각 환경의 실제 접속 주소와 `SNS_OAUTH_ORIGIN`이 일치해야 한다. IP 주소나 다른 도메인으로 접속해 연결을 시작하면 잘못된 출처로 거절된다. 로컬 `.env_dev`를 수정한 뒤에는 개발 서버를 재시작한다. Meta의 로그인 설정이 localhost를 허용하지 않는 경우 개발 도메인에서 검증한다.

로컬 환경파일은 배포 파일에 포함되지 않는다. 로컬에 입력한 앱 ID와 시크릿은 개발서버의 `/etc/majungmul/.env_dev`에도 별도로 설정하고 `majungmul-dev` 서비스를 재시작해야 한다. 기존 암호화 키와 다른 환경의 설정은 유지한다.

### Instagram 통합 로그인 설정

1. Meta 앱의 **이용 사례 → Instagram API → API setup with Unified login**에서 사용할 구성을 선택한다.
2. **앱 설정 → 기본 설정**의 Meta 앱 ID와 앱 시크릿을 `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET`에 입력한다.
3. 선택한 **Instagram 로그인 호환** 구성의 숫자 **구성 ID**를 `INSTAGRAM_CONFIG_ID`에 입력한다. 앱 ID나 계정 ID와는 다른 값이다.
4. 아래 Instagram 콜백 주소를 리디렉션 URL에 등록하고, 구성에 `instagram_basic`, `instagram_content_publish` 권한이 포함되어 있는지 확인한다. 콘솔에서 추가로 필수인 권한은 해당 구성 안내를 따른다.
5. 사이트에서 계정을 연결한다. 승인한 Instagram 계정이 여러 개면 게시할 계정을 직접 선택한다. 회원마다 승인한 계정과 토큰을 따로 저장하며 서비스 운영자의 계정으로 대체하지 않는다.

구성 ID가 있으면 Meta 통합 로그인과 `graph.facebook.com`을 사용한다. BISU 토큰의 유효성·앱 ID·게시 권한·만료 정보를 확인하고, `/me/assigned_instagram_accounts`에서 승인된 계정을 조회한다. `/me`의 시스템 사용자 ID를 Instagram 계정 ID로 사용하지 않는다. 만료된 BISU 토큰은 계정을 다시 연결하며, 기존 Instagram용 토큰 갱신 API에 보내지 않는다.

기존 **Instagram Login** 앱을 계속 쓰는 환경은 `INSTAGRAM_CONFIG_ID`를 비우고 기존 Instagram 전용 앱 ID·시크릿을 사용한다. 이 경우 `instagram_business_basic`, `instagram_business_content_publish` 권한을 사용한다. 두 로그인 방식 사이에 설정을 변경하면 기존 연결은 다시 승인해야 한다.

공식 문서: [Instagram Unified Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started), [토큰 검증](https://developers.facebook.com/docs/graph-api/reference/debug_token/).

### Instagram 웹훅 확인 및 수신

- 개발 콜백 URL: `https://dev.maonai.co.kr/api/sns/instagram/webhook`
- Meta의 **인증 토큰 / Verify token**에는 서버의 `INSTAGRAM_WEBHOOK_VERIFY_TOKEN`과 같은 값을 입력한다. 별도로 생성한 긴 무작위 문자열을 사용하며, 계정 액세스 토큰이나 앱 시크릿을 입력하지 않는다.
- 로컬 `.env_dev`와 개발서버 `/etc/majungmul/.env_dev`에 각각 설정하고 서버를 재시작한다. 실제 값은 Git에 올리지 않는다. 운영은 별도 토큰과 운영 배포가 필요하다.
- **요청에 클라이언트 인증서를 첨부** 옵션은 끈 상태로 둔다. 이 엔드포인트는 HTTPS와 Meta 이벤트 서명으로 검증한다.
- GET은 `hub.mode=subscribe` 및 확인 토큰을 검사한 뒤 `hub.challenge`를 JSON이나 HTML로 감싸지 않고 그대로 응답한다. 설정 누락은 503, 잘못된 확인 토큰은 403이다.
- 개발용 Nginx 설정은 이 경로의 요청 로그를 끄므로 쿼리 문자열의 확인 토큰을 기록하지 않는다. 운영 배포 시에도 같은 로그 보호 설정이 필요하다.
- POST는 `INSTAGRAM_CLIENT_SECRET`으로 원본 요청 본문의 `X-Hub-Signature-256`을 검증한다. 본문은 최대 1 MiB이며, 검증된 Instagram 알림에만 200을 응답한다. 로그인 쿠키는 필요하지 않다.
- 현재는 확인 및 수신 응답만 제공하며 이벤트 본문을 저장하지 않는다. 댓글·DM 자동 처리, 계정별 이벤트 구독은 구현되어 있지 않으므로 해당 필드를 임의로 구독하지 않는다. 회원별 OAuth 연결과 게시 기능은 기존 경로를 사용한다.
- OAuth 리디렉션 URL(`/api/sns/official?callback=instagram`)과 이 웹훅 콜백 URL은 다르다. 웹훅 검증 통과가 앱 검수 승인 또는 일반 회원 공개를 의미하지 않는다.

공식 문서: [Meta 웹훅 검증 및 이벤트 서명](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/).

앱마다 다음 Redirect URI를 정확히 등록한다. 운영 앱에는 `dev.maonai.co.kr` 대신 `maonai.co.kr`을 쓴다. 로컬 Google 테스트는 `http://localhost:5180`을 별도로 등록한다.

| 채널 | 개발 콜백 주소 | 필요한 권한 / 계정 |
| --- | --- | --- |
| Instagram | `https://dev.maonai.co.kr/api/sns/official?callback=instagram` | 통합 로그인: `instagram_basic`, `instagram_content_publish`; 프로페셔널 계정 |
| Threads | `https://dev.maonai.co.kr/api/sns/official?callback=threads` | `threads_basic`, `threads_content_publish` |
| Facebook | `https://dev.maonai.co.kr/api/sns/official?callback=facebook` | `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`; 게시 권한이 있는 페이지 |
| YouTube | `https://dev.maonai.co.kr/api/sns/official?callback=youtube` | `youtube.upload`, `youtube.readonly`; 업로드할 YouTube 채널 |

Meta 앱은 먼저 테스트 역할 계정으로 연결하고, 일반 고객에게 제공하기 전 해당 권한의 앱 검수·고급 액세스와 필요한 비즈니스 인증을 마친다. 개인정보처리방침, 데이터 삭제 안내, 앱 도메인 등 콘솔에서 요구하는 항목도 등록한다. Google Cloud에서는 YouTube Data API v3를 활성화하고 OAuth 동의 화면·테스트 사용자·웹 클라이언트를 설정한다. 외부 일반 사용자 제공 시 Google의 OAuth 검증 요건을 충족해야 한다.

공식 문서: [Instagram Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login), [Instagram 게시](https://developers.facebook.com/documentation/instagram-platform/content-publishing), [Threads 권한](https://developers.facebook.com/documentation/threads/get-started/get-access-tokens-and-permissions), [Facebook Pages](https://developers.facebook.com/documentation/pages-api/getting-started), [Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [YouTube 업로드](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert).

## Facebook 승인 후 연결 실패 확인

Facebook 승인 화면의 ‘계속’ 이후 실패하면 앱은 원인에 따라 다시 허용할 게시 권한이나 선택할 페이지를 안내한다. `facebook_permissions_missing`은 요청한 페이지 권한이 전부 승인되지 않은 경우이고, `facebook_no_pages`는 조회 결과에 `CREATE_CONTENT` 권한을 가진 페이지가 없는 경우다. 페이지 조회 자체가 실패한 `facebook_pages_check_failed`와 구분한다. 승인 코드 교환, 장기 토큰 교환, 토큰 유효기간 확인 실패도 각각 다른 오류 코드로 전달한다.

개발서버의 `journalctl -u majungmul-dev`에서 `[official oauth]` 로그를 확인한다. 로그에는 채널·처리 단계·정해진 오류 코드와 제공자의 숫자 HTTP/오류/하위 오류 코드만 남긴다. 요청 URL, 승인 코드, state, 토큰, 원본 오류 메시지·스택, 계정 정보는 남기지 않는다. 기존 실패 기록에는 세부 원인이 없으므로 이 진단이 배포된 뒤 마중물에서 새 연결을 시작해야 실제 원인을 확인할 수 있다. 테스트 통과는 실제 계정 연결이나 공개 게시 성공을 뜻하지 않는다.

## YouTube 운영자 설정 및 회원 연결

1. Google Cloud에서 마중물 서비스의 프로젝트를 선택하고 **YouTube Data API v3**를 사용 설정한다.
2. Google Auth Platform에서 앱 이름, 지원 이메일, 홈페이지, 개인정보처리방침과 소유 도메인을 등록한다. 다른 회사의 회원도 연결하므로 외부 사용자용으로 구성한다.
3. 데이터 액세스에 `https://www.googleapis.com/auth/youtube.upload`, `https://www.googleapis.com/auth/youtube.readonly`를 등록한다. 업로드와 연결된 채널 확인에 사용한다. 테스트 단계에는 테스트 사용자로 등록한 Google 계정을 사용하며, 일반 회원 공개 전 필요한 OAuth 검증을 진행한다.
4. OAuth 클라이언트 유형은 **웹 애플리케이션**으로 만들고 아래 리디렉션 URI를 정확히 등록한다. 연결할 환경의 주소만 등록해도 된다.
   - 로컬: `http://localhost:5180/api/sns/official?callback=youtube`
   - 개발: `https://dev.maonai.co.kr/api/sns/official?callback=youtube`
   - 운영: `https://maonai.co.kr/api/sns/official?callback=youtube`
5. 발급된 클라이언트 ID와 시크릿을 해당 환경의 서버 파일에 넣는다. Google API 키, Meta 앱 ID, YouTube 채널 ID로 대신하지 않는다.

```dotenv
GOOGLE_CLIENT_ID=발급받은_웹클라이언트_ID.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=발급받은_웹클라이언트_시크릿
# 로컬 .env_dev
SNS_OAUTH_ORIGIN=http://localhost:5180
# 개발서버 /etc/majungmul/.env_dev에서는 https://dev.maonai.co.kr
```

로컬 `.env_dev`는 Git 배포에 포함되지 않는다. 개발서버에는 별도로 설정하고 서비스를 재시작해야 한다. 기존 `CHANNEL_CREDENTIAL_KEY` 또는 `SESSION_SECRET`은 유지한다. ID·시크릿과 Google 콘솔 설정은 운영자만 준비하며 일반 회원에게 요구하지 않는다.

회원은 `올리기 → YouTube 연결 → Google 계정·채널 선택 → 권한 승인`을 진행한다. 돌아오면 연결된 채널 이름과 보관된 생성 영상, 제목·설명, 아동용·AI 합성 답변을 확인할 수 있다. `이 채널에만 지금 올리기` 또는 선택 채널 게시 버튼을 눌러야 업로드한다. 로그인 성공 자체로 게시하지 않는다. `Google에서 채널 변경`은 새 OAuth를 시작하며, 취소하면 기존 연결을 유지한다. `연결 해제`는 해당 회원의 연결만 삭제한다.

연결이 유효하면 다음 게시에 재사용하며, 서버가 저장한 갱신 토큰으로 액세스 토큰을 갱신한다. Google의 추가 인증, 권한 철회, 갱신 토큰 만료 시에는 다시 연결해야 할 수 있다. 개발·운영은 저장소가 별도이므로 각각 연결한다.

실계정 검증 시에는 서로 다른 회원 두 명이 각각 자신의 채널에 연결되는지, 생성 영상이 로그인 후에도 남아 있는지, 공개 게시 링크의 채널이 올바른지 확인한다. 모의 테스트만으로 실제 Google 앱 승인이나 공개 게시 성공을 판단하지 않는다.

## 사용자 흐름과 지원 범위

1. 글과 홍보 이미지 또는 숏츠를 준비하고 `올리기`에서 채널을 선택한다.
2. `공식 계정 연결`을 누르면 해당 SNS 로그인·권한 동의 화면으로 이동한다. 돌아올 때 준비한 글과 현재 글의 영상·게시 설정을 복원한다. 영상은 해당 브라우저 CacheStorage에 최대 2시간 임시 보관하며 계정·글·원본이 맞을 때만 다시 사용한다.
3. Facebook은 권한을 가진 페이지 목록에서 가게 페이지를 직접 선택한다. 개인 프로필 게시를 지원하지 않는다.
4. Instagram은 JPEG 사진 1~5장 또는 MP4 릴스, Threads/Facebook은 글·사진·MP4, YouTube는 MP4 영상을 게시한다. 영상과 사진을 한 게시물에 혼합하지 않는다.
5. YouTube는 아동용 콘텐츠 여부와 AI 합성 콘텐츠 여부를 명시적으로 선택한다. Shorts는 별도 업로드 API가 없으므로 생성된 15초 세로 영상을 Videos API로 업로드한다.
6. 공개 게시 후 채널별 완료 상태와 실제 게시물 링크를 제공한다. 현재 예약 게시는 지원하지 않는다.

브라우저에서 사진을 JPEG로 변환한다. Instagram 사진은 지원 비율 밖이면 흰 여백을 넣어 자르지 않고 맞춘다. 파일 제한은 사진 8MB, 영상 100MB다. 무료 사용 연결은 해당 브라우저에서 2시간, 회원 연결은 회원 소유로 보관된다. 토큰 만료·권한 회수 등으로 재연결이 필요할 수 있다. `연결 해제`는 마중물에 저장된 토큰을 삭제하며 SNS 자체의 앱 권한 철회는 해당 SNS 설정에서도 할 수 있다.

## 저장·보안·게시 결과

- 관리 대상 DB 스키마는 변경하지 않는다. 토큰과 게시 요청은 서버의 암호화된 영속 저널 `state.enc`에 저장한다. 회원·무료 세션별 소유자를 서버에서 판정하며 토큰은 브라우저에 보내지 않는다.
- EC2 서비스의 `StateDirectory`를 사용한다. 개발은 `/var/lib/majungmul-official-dev/official-social`, 운영은 `/var/lib/majungmul-official-prod/official-social`이다. 로컬 기본은 `~/.majungmul-official-dev`; 필요하면 `SNS_OFFICIAL_ROOT`로 지정한다. 디렉터리 0700, 파일 0600을 사용한다. 파일과 암호화 키를 함께 보호·백업해야 연결을 복구할 수 있다.
- OAuth state는 일회용이며 세션에 묶인다. Google은 PKCE도 사용한다. 변경 요청은 지정한 사이트 출처만 허용한다.
- 게시 요청 번호를 영속 저장해 중복 클릭과 응답 유실을 처리한다. 결과가 불명확하거나 서버가 중간에 재시작된 요청은 자동 재발행하지 않는다. `결과 확인 필요`이면 SNS를 먼저 확인한 뒤 새 게시를 시작한다.
- 업로드 완료와 공개 게시 완료를 구분한다. YouTube는 처리 성공·공개 상태까지 조회한다. 실제 계정 테스트 전에는 모의 API 테스트 통과만으로 공개 게시 성공을 주장하지 않는다.
- 게시 작업은 서버에서 한 번에 하나씩 처리한다. 배포 스크립트는 인증된 `/api/sns/official?action=health`의 진행 중 요청 수를 확인하고 작업 중이면 배포를 중단한다. 점검에는 기존 `SNS_WORKER_SECRET`을 사용한다.

## 임시 S3 미디어

공식 API가 접근할 임시 객체는 비공개 버킷의 다음 키에 저장한다. 기존 자료함의 장기 보관 파일과 분리된다.

```text
dev/sns-temp/<서버에서 계산한 소유자 해시>/<UUID>.jpg
dev/sns-temp/<서버에서 계산한 소유자 해시>/<UUID>.mp4
prod/sns-temp/<서버에서 계산한 소유자 해시>/<UUID>.jpg
```

SNS에는 유효기간 1시간의 서명된 GET URL을 전달한다. 버킷 전체 공개는 필요하지 않다. 앱 역할에는 해당 prefix의 `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` 권한이 필요하다. 게시 종료 시 임시 객체를 삭제한다. 미사용 파일은 2시간 후 사용할 수 없으며 다음 업로드에서 만료 파일 정리를 시도한다. 서비스가 사용되지 않는 동안에도 S3의 고아 객체를 정리하려면 `dev/sns-temp/`, `prod/sns-temp/`에 각각 1일 만료 Lifecycle 규칙을 추가한다. 기존 자료함 prefix에는 적용하지 않는다. 로컬 임시 디스크도 주기적으로 정리하거나 서비스 이용 시 정리되도록 점검한다.

## 검증 한계

외부 앱 ID·Secret이 없는 환경은 `관리자 연결 설정 필요`로 표시한다. 자동화 검사는 가짜 HTTP 응답·저장소·DOM으로 OAuth, 권한, 소유자 분리, 중복 요청, 실패와 완료를 검증한다. 실제 앱 승인, 실제 사용자 OAuth 동의, 계정별 공개 게시·영상 처리는 별도의 실계정 검증이 필요하다.

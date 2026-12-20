# 회원 사진·숏츠 보관

`materials`는 자료 설명, `media_files`는 S3 객체와 소유권을 관리한다. 한 회원이 여러 자료를, 한 자료가 원본·완성 영상·썸네일 등 여러 파일을 가질 수 있다. `(user_id, material_id)` 외래키는 다른 회원 자료 연결을 거부한다. 기존 사진과 글은 일괄 변경하지 않는다.

## 저장 구조

- 버킷: `S3_MEDIA_BUCKET`. 현재 연결 버킷 `majungmul-s3-243601707067-ap-northeast-3-an`.
- 리전: `AWS_REGION=ap-northeast-3`.
- 객체 키: `{APP_ENV}/users/{user UUID}/{한국시간 YYYY/MM/DD}/{photos|shorts}/{file UUID}/{original|final|thumbnail}.{확장자}`.
- 업로드 임시 객체: `{APP_ENV}/tmp/{file UUID}/upload`. 개발 임시 객체만 1일 후 정리한다.
- 같은 날/회원/파일명도 파일 UUID로 분리한다. 재시도는 같은 request UUID를 사용하고, 재생성은 새 UUID를 쓴다.
- DB에는 서명 URL·영상 바이트를 저장하지 않는다. `created_at`은 UTC, 화면 날짜는 한국시간. 날짜 및 ID를 기준으로 30개씩 조회한다.

## API와 화면

`/api/shop/media`는 회원 세션만 사용한다. 무료사용·예시사용은 현재 브라우저와 다운로드 방식을 유지한다.

1. 로그인한 회원의 새 사진은 기존 자료 저장 후 원본을 업로드한다. JPG·PNG·WebP, 최대 20MB. 기존 DB 사진의 자동 이관은 하지 않는다.
2. 두 방식의 숏츠 완성 후 최대 100MB MP4/WebM을 자동 저장한다. 저장 실패는 생성 실패와 구분하고 **자료함 저장 다시 시도**로 동일 파일만 재시도한다.
3. 서버가 pending 파일 행을 만들고 10분 유효한 PUT URL을 발급한다. Content-Type·Content-Length·SHA256·객체 키를 묶어 서명하고 If-None-Match로 임시 파일 덮어쓰기를 거부한다.
4. 완료 API가 크기·유형·체크섬·파일 ID를 확인한 후 최종 경로로 복사하고 ready로 바꾼다. 완료 응답이 유실되어도 재시도가 중복 파일을 만들지 않는다. 업로드 URL 재사용은 임시 파일에만 영향을 주며 완성 파일을 변경하지 않는다.
5. 자료함의 **저장한 사진·숏츠**에서 날짜별 조회·보기·다운로드·삭제를 제공한다. 재생/다운로드 URL은 소유권 확인 후 15분간 발급한다. 회원 변경 시 진행 중 클라이언트 요청을 중단하고, 서버도 예상 회원 ID와 실제 세션을 비교한다.
6. 삭제는 소유 자료를 잠근 뒤 S3 파일을 삭제하고 DB를 지운다. S3 삭제 실패 시 DB 연결을 남겨 재시도한다. 일부 객체 삭제 후 실패하면 해당 자료의 삭제를 다시 실행해야 한다. 썸네일 role은 지원하지만 자동 썸네일 생성은 별도 기능이다.

## 개발 DB 및 설정

개발 마이그레이션: `npm run db:media:dev` (`.env_dev`의 `majungmul_dev`만 허용).
신규 환경에서는 `deploy/rds/schema.sql` 적용 뒤 `deploy/rds/media-files.sql`을 적용한다. 기존 운영 DB/파일을 자동 변경하는 코드는 없다.

```dotenv
S3_MEDIA_BUCKET=majungmul-s3-243601707067-ap-northeast-3-an
AWS_REGION=ap-northeast-3
APP_ENV=dev
# EC2 only. Local development leaves this unset/0 and uses the AWS CLI profile.
S3_USE_INSTANCE_ROLE=1
```

로컬은 AWS 기본 자격 증명 체인(기존 CLI 프로필), EC2는 `S3_USE_INSTANCE_ROLE=1`로 `majungmul-media-dev` IAM 역할을 직접 조회한다. SDK는 자격 증명 외 일반 설정에서도 홈 디렉터리를 조회한다. 개발 systemd 서비스는 `RuntimeDirectory=majungmul-dev`, `Environment=HOME=/run/majungmul-dev`로 서비스 전용 홈을 제공한다. 여기에 AWS 키를 저장하지 않는다. 신규 서버에는 저장소의 `deploy/ec2/majungmul-dev.service`를 설치하고 `systemctl daemon-reload`를 실행해야 한다. EC2 역할은 위 버킷의 `dev/*`에 한정해 Get/Put/DeleteObject, 해당 prefix 목록, 버킷 리전 조회만 허용한다. 운영은 별도 승인 후 prod 경로 권한/DB/환경을 구성한다. 브라우저에 AWS 자격 증명을 전달하지 않는다.

버킷 공개 접근 차단은 유지한다. 개발 CORS는 `http://localhost:5180`, `http://127.0.0.1:5180`, `https://16.208.56.91:8443`의 GET/HEAD/PUT 및 content-type/if-none-match/range/x-amz-*만 허용한다. CORS는 소유권 검사를 대신하지 않는다. 기존 SNS 파일 업로드/로그인 동작은 변경하지 않는다.

## 검증

기본 `npm test`에는 API 인증·CSRF·계정 변경·업로드 제한·날짜 경로 검사가 포함된다. `TEST_MEDIA_DB=1`로 `media-files.integration.test.ts`를 실행하면 개발 DB에서 격리된 임시 회원을 만들어 복합 외래키/소유권/중복 방지를 검사한다. `TEST_MEDIA_S3=1`도 설정하면 실제 S3 업로드·체크섬·다운로드·삭제를 검사하며 finally에서 테스트 파일·회원·자료를 정리한다. 실제 고객 사진/계정을 테스트에 사용하지 않는다.

AWS 근거: [서명 URL](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html), [조건부 쓰기](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html), [CORS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/enabling-cors-examples.html).

# RDS 연동

- Engine: PostgreSQL
- Endpoint: `majungmuldb.cav6wiwhibh6.ap-northeast-3.rds.amazonaws.com:5432`
- 운영 데이터베이스: `majungmul` (`http://16.208.56.91`)
- 개발 데이터베이스: `majungmul_dev` (`http://16.208.56.91:8080`, 로컬 Vite)
- Schema: `schema.sql`

## 1) 스키마 적용 (EC2에서)

```sh
sudo dnf install -y postgresql15
export DATABASE_URL='postgresql://USER:PASSWORD@majungmuldb.cav6wiwhibh6.ap-northeast-3.rds.amazonaws.com:5432/DBNAME?sslmode=require'
psql "$DATABASE_URL" -f schema.sql
```

## 2) 앱 환경변수

`/etc/majungmul/env` 에 동일 `DATABASE_URL` 을 넣고 `majungmul.service` 를 재시작한다.

## 3) 확인

```sh
curl -s http://127.0.0.1:3000/api/health/db
# {"ok":true,"at":"..."}
```

비밀번호·계정 정보는 저장소에 넣지 않는다.

## 포인트 스키마와 앱 권한

포인트 조회·차감·환불 및 관리자 서비스 화면은 이미 준비된 테이블을 사용하며,
요청 처리 중 `CREATE TABLE`이나 `ALTER TABLE`을 실행하지 않는다.
앱의 `DATABASE_URL`은 `majungmul_dev` 같은 서비스 계정을 그대로 사용한다.
테이블 소유자인 `majungmuladmin`으로 앱을 실행하거나 앱 계정에 소유권을 줄 필요가 없다.

새 DB를 준비할 때는 테이블 소유자 권한으로 `deploy/rds/schema.sql`과
`deploy/rds/billing.sql`을 별도 적용하고 앱 계정에 데이터 접근 권한을 부여한다.
기존 DB는 `services.code`, `services`·`member_service_grants`의 `point_amount`·`point_period`,
`member_point_cycles`, `member_point_topups`가 준비되어 있는지 먼저 확인한다.
오래된 생성 횟수의 포인트 전환도 요청 처리 중 자동으로 수행하지 않으므로,
구형 DB의 업그레이드가 필요한 경우 기존 값을 보존하는 별도 마이그레이션으로 처리한다.

## 로컬 개발 (SSH 터널)

RDS는 VPC private이라 로컬 Vite는 EC2를 통해 터널링한다.

```powershell
# 1) TCP 22 가 열려 있어야 함 (안 되면 핫스팟 / SG)
.\deploy\rds\local-tunnel.ps1

# 2) 프로젝트 .env (gitignored)
# DATABASE_URL=postgresql://USER:PASS@127.0.0.1:5433/majungmul_dev?sslmode=require

# 3) 확인
# http://localhost:8080/api/health/db  → {"ok":true}
# 로그인/회원가입 → /api/auth/login|signup → users 테이블
```

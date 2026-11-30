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

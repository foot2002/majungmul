# 네이버 연결 후 스위치 게시

## 사용자 요청과 범위

네이버 블로그도 인스타그램·유튜브처럼 연결하고 스위치로 선택한 후 공통 올리기 버튼으로 게시한다. 휴대폰 사용자가 가능한 적은 조작으로 게시하는 것이 목적이다. 직접 복사·붙여넣기로 게시하는 UI는 제거한다. 로컬 구현만 한다. 커밋·푸시·머지·배포·실제 계정 공개 발행을 하지 않는다.

## 접근 방식

- 공식 글쓰기 OAuth API: 네이버 공식 종료 공지로 사용할 수 없다.
- 휴대폰 공유/복사: 이미 구현되어 있지만 사용자가 원하는 자동 입력·발행을 충족하지 않는다.
- 기존 네이버 실행기 재사용: 로그인 전용 작업을 추가하고 기존 자동 입력/발행·휴대폰 인증 화면을 연결한다. 요청된 연결→선택→게시 흐름을 구현하는 방식으로 채택한다.

네이버가 요구하는 보안인증을 우회하거나 대신 풀지 않는다. 인증은 사용자에게 보여주고 완료되면 작업을 이어간다. 연결 성공만으로 게시하지 않는다. 회원 간 연결·작업·사진을 섞지 않는다.

## 동작과 상태

1. 올리기 목록의 네이버 행도 다른 채널과 같은 스위치를 표시한다. 연결되지 않았으면 연결하기를 제공한다. 스위치는 사용자 선택이고 게시 준비 여부는 공통 버튼에서 확인한다.
2. 연결하기를 누르면 즉시 로그인 전용 작업을 시작한다. 기존 연결을 재사용하거나 네이버 로그인 화면을 열고 글쓰기 가능한 블로그 확인까지만 실행한다. 추가 인증은 기존 원격 화면을 통해 사용자가 직접 처리한다.
3. 회원은 기존 암호화 저장소와 회원별 브라우저 프로필을 재사용한다. 무료사용 연결은 최대 2시간의 소유자별 임시 세션으로 유지하고 비밀번호를 영속 저장하지 않는다. 연결 해제/만료/재시작 시 임시 연결은 폐기한다.
4. 공통 올리기는 연결 상태·본문·사진을 먼저 확인하고 사용자가 고른 채널만 게시한다. 네이버 사진은 실제 선택된 최대 5장을 입력 순서대로 전달한다. 저장된 사진이 일부 누락되면 게시를 막는다.
5. 발행 요청 번호를 글/계정에 묶어 보관한다. 응답 유실·처리 중·결과 불명은 자동 재발행하지 않는다. 게시 완료는 실행기가 실제 발행 URL을 확인한 경우에만 기록한다.
6. 네이버 인증이 필요하면 네이버 상세 화면을 열고 진행 상태를 표시한다. 다른 채널을 선택하지 않거나 복사 공유를 썼다는 이유로 게시 완료를 표시하지 않는다.
7. 예시/미리보기에서는 로그인 및 게시 요청을 실행하지 않는다. 배포나 운영 환경은 변경하지 않는다.

## API와 구성

기존 `/api/sns/naver` 프록시와 소유자 검증을 유지한다. 실행기에 `POST /naver/connections`를 추가한다. 입력은 `{requestId, credentials?:{username,password}}`; 연결 작업은 `kind:connect`이며 `done`이어도 게시물이 아니다. 기존 게시 작업은 `kind:publish`로 구분한다. 상태 응답은 `connected`, `saved`, `username`, `blogUrl?`, `expiresAt?`, `jobs`, `capacity?`를 제공한다. 기존 저장 계정 및 기존 직접 게시 호출과 호환한다.

프런트엔드는 별도 네이버 채널 컨트롤러로 연결·진행·재시도·끊기를 관리한다. 기존 NaverRemoteAuth를 재사용한다. 공통 올리기에서는 이 컨트롤러의 준비/게시 함수를 사용하고 실제 결과만 기록한다. 기존 네이버 패널과 다른 SNS API는 호환을 유지한다.

## 검증

가짜 네이버 브라우저/HTTP 응답으로 연결이 게시를 호출하지 않는지, 연결을 재사용하는지, 소유자 격리·임시 세션 만료·재시작·취소·중복 요청을 검사한다. DOM 테스트는 연결 후 스위치와 공통 버튼, 사진 준비, 추가 인증, 완료와 불명 상태를 검사한다. 로컬 휴대폰 크기 브라우저에서 연결/선택/게시 전체 화면 흐름을 확인한다. 실계정 네이버 인증 및 실제 공개 발행 성공으로 보고하지 않는다.

## 2026-12-21 one-click connection refinement

The latest user instruction supersedes the optional manual-copy fallback. The outer Connect action starts an owned login-only job immediately. Existing member sessions/credentials are reused; otherwise the existing remote Naver screen accepts the user's own login and security verification. No duplicate app credential form. Completion rechecks the worker's connected state and returns to the channel list without selecting the switch or publishing. Publication still requires the explicit common publish action. Remove manual copy/share entry points and self-reported publication results. Local changes only.

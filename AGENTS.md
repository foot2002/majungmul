<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- The app is a port of reference/majungmul-app.html: src/styles.css is its original CSS verbatim, src/majungmul/shell.ts its body markup, src/majungmul/app.ts its script (state S/M/UI, render, data-act handlers). Why: pixel/behavior parity with the reference; edit these instead of re-implementing in JSX/Tailwind.

## 개발 및 배포 순서

- 기능 수정은 로컬 작업 브랜치에서 한다. 개발서버 릴리스 파일을 직접 편집하지 않는다.
- 로컬 기본 실행 `npm run dev`는 EC2와 같은 `remote-server.mjs` / `RemoteBrowser` 경로를 사용한다. `dev:server`도 같은 명령의 별칭이다. 기본 주소는 `http://localhost:5180`이다. 별도 PC Chrome 인증 성공만으로 서버 발행 성공을 판단하지 않는다.
- 작업을 커밋한 후 작업 브랜치에서 `npm run release:dev`를 실행한다. 로컬 통합 검증 → 작업 브랜치와 `dev` 푸시 → `dev` 개발서버 배포 순서를 사용한다. 완료 후 원래 작업 브랜치로 돌아온다.
- 개발 배포는 깨끗한 `dev`와 최신 `origin/dev`의 커밋이 일치해야 한다. 기존 커밋 재배포는 `dev`에서 `npm run deploy:dev`를 사용한다. 운영 `main`은 별도 요청 시 배포한다.
- 자동 브라우저 검사는 가상 인증 페이지를 사용한다. 실제 네이버 추가 인증 및 공개 발행이 검증되지 않았다면 성공했다고 보고하지 않는다.
- 절차와 환경 차이는 [개발서버 배포 안내](deploy/ec2/README.md)를 따른다.

## 이용 방식

세 이름은 이후 수정 범위를 가리킨다. 그 이름으로 고치라고 하면 아래 경로만 바꾼다.

- **무료사용** (`freeMode`, `/?mode=guest`): 로그인 없이 브라우저 키 `mj_free_key`로만 구분한다. 데이터는 `localStorage`의 `gk2-free:<키>:state`, `gk2-free:<키>:mats`에만 둔다. 생성 횟수는 `free_use_policy.create_limit`(기본 10)과 `free_use_ledger`로 제한하고, 관리자는 `PATCH /api/free/quota`로 바꾼다. 회원 `gk2-state`와 RDS 가게 행에 쓰지 않는다.
- **회원사용** (`AUTH.user`, 로그인 후): 회원·로그인·가게 정보는 RDS에 둔다. 같은 아이디면 어느 환경에서나 `shop_state`를 그대로 보여 준다. 생성·수정 제한은 `member_post_grants`와 `member_post_ledger`를 따른다.
- **예시사용** (`exampleMode`, `/?mode=example`): 로그인 없이 예시 가게(온기카페)만 보여 준다. 매번 `exampleState`로 시작하고 저장하지 않는다. 글 만들기는 `fallbackDrafts` 샘플만 쓰고 AI를 호출하지 않는다.

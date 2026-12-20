# 공개 정책 페이지

메인페이지와 가이드·요금제의 공통 푸터에서 다음 페이지를 연다. 로그인, DB 접속 또는 JavaScript 실행 없이도 본문 HTML을 받을 수 있다.

| 용도 | 개발 주소 | 운영 배포 후 주소 |
| --- | --- | --- |
| 개인정보처리방침 | https://dev.maonai.co.kr/privacy | https://maonai.co.kr/privacy |
| 이용약관 | https://dev.maonai.co.kr/terms | https://maonai.co.kr/terms |
| 사용자 데이터 삭제 안내 | https://dev.maonai.co.kr/data-deletion | https://maonai.co.kr/data-deletion |

`/terms#refund`는 약관의 청약철회·환불 항목이다. 콘텐츠는 `src/site/legal-pages.tsx`, 공통 푸터는 `src/site/footer.ts`, 공개 사업자·문의 정보는 `src/site/legal-info.ts`에서 관리한다. 라우트 트리는 Vite/TanStack이 생성한다.

## 현재 기본안과 확인이 필요한 정보

- 운영 사업자명, 개인정보 담당자, 문의·삭제 요청 이메일은 운영자가 확인한 값을 사용한다. 현재 미입력이며, 화면에도 연락처 확인 중 및 요청 미접수 상태를 명시한다. 개인 회원 이메일이나 임의로 만든 서비스 이메일을 접수처로 사용하지 않는다.
- 실제 사업자 고지 사항, 결제·환불 운영 기준, 기록 종류별 보유 기간, AI/클라우드 등 처리업체와 국외 이전 세부 사항을 운영 사실에 맞게 확정해야 한다. 본문은 기본 안내이며 법률 검토 또는 Meta 심사 승인을 의미하지 않는다.
- 문의 이메일이 확정되면 수신·본인 확인·삭제 범위 확인·처리 결과 회신을 실제 운영해야 한다. 연락처만 입력했다고 삭제 처리가 자동 구현되는 것은 아니다.
- 본문이나 처리 조건을 변경하면 마지막 수정일을 갱신한다.

## Meta 설정

`/data-deletion`은 **Data deletion instructions URL**에 사용하는 안내 페이지다. **Data Deletion Request Callback URL**에 넣는 API가 아니다. 이 작업에서는 signed_request를 검증해 데이터를 삭제하고 확인 번호를 반환하는 콜백을 구현하지 않았다.

기존 자료함의 자료 삭제 및 공식 SNS 연결 해제를 안내한다. 전체 계정 삭제, 게시 이력 삭제와 법정 보관 항목은 별도 확인·처리 대상이다. 이미 SNS에 발행한 글·이미지·영상은 서비스의 자료 삭제로 자동 삭제되지 않는다.

참고: [Meta 데이터 삭제 안내](https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/data-deletion-callback), [개인정보보호위원회 처리방침 작성지침 안내](https://pipc.go.kr/np/cop/bbs/selectBoardArticle.do?bbsId=BS074&mCode=C020010000&nttId=11133).

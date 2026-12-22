const messages = {
  access_denied: "SNS 연결 권한을 허용하지 않았어요. 다시 연결할 수 있어요.",
  setup_required: "SNS 연결 설정을 확인해야 해요. 서비스 관리자에게 문의해 주세요.",
  invalid_state:
    "SNS 연결 요청이 만료되었거나 이미 처리됐어요. 마중물에서 계정 연결을 다시 시작해 주세요.",
  session_mismatch:
    "연결을 시작한 마중물 로그인 정보가 확인되지 않아요. 같은 브라우저에서 로그인한 뒤 다시 연결해 주세요.",
  missing_code: "SNS 승인 정보가 전달되지 않았어요. 마중물에서 계정 연결을 다시 시작해 주세요.",
  connection_changed: "진행 중에 SNS 연결이 변경됐어요. 연결 상태를 확인해 주세요.",
  facebook_code_exchange_failed:
    "Facebook 승인 정보를 확인하지 못했어요. 마중물에서 계정 연결을 다시 시작해 주세요. 반복되면 관리자에게 문의해 주세요.",
  facebook_token_extension_failed:
    "Facebook 연결을 유지하는 데 필요한 인증 정보를 받지 못했어요. 다시 연결해 주세요. 반복되면 관리자에게 문의해 주세요.",
  facebook_permissions_check_failed:
    "Facebook에서 허용된 권한을 확인하지 못했어요. 다시 연결해 주세요.",
  facebook_permissions_missing:
    "Facebook 연결 화면의 ‘설정 수정’에서 페이지 조회·게시 권한을 모두 허용한 뒤 다시 연결해 주세요.",
  facebook_pages_check_failed:
    "Facebook 페이지 목록을 불러오지 못했어요. 다시 연결해 주세요. 반복되면 관리자에게 문의해 주세요.",
  facebook_no_pages:
    "게시할 수 있는 Facebook 페이지를 찾지 못했어요. ‘설정 수정’에서 가게 페이지를 선택하고, 연결한 계정에 콘텐츠 게시 권한이 있는지 확인해 주세요.",
  facebook_token_details_failed:
    "Facebook 인증 정보의 유효기간을 확인하지 못했어요. 관리자에게 문의해 주세요.",
  connection_failed: "SNS 연결을 완료하지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요.",
} as const;

export type OfficialOAuthErrorCode = keyof typeof messages;
export function officialOAuthErrorMessage(code: string): string {
  return Object.prototype.hasOwnProperty.call(messages, code)
    ? messages[code as OfficialOAuthErrorCode]
    : messages.connection_failed;
}

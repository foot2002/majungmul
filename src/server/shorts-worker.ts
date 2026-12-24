// This module is the entire background-render implementation shipped to Workers.
// The normal studio reads this capability before selecting browser recording.
export async function serverRendererAvailable() {
  return false;
}

export async function handleShortsJob(_request: Request) {
  return Response.json(
    { error: "이 환경에서는 서버 합성을 지원하지 않아요. 브라우저에서 쇼츠를 만들어 주세요.", code: "SHORTS_NOT_ACCEPTED" },
    {
      status: 501,
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    },
  );
}

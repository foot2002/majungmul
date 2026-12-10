// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setMediaAccount, uploadMemberFile } from "@/lib/member-media-client";

const fetchMock = vi.fn();
const input = {
  requestId: "11111111-1111-4111-8111-111111111111",
  role: "video" as const,
  title: "테스트",
  mode: "video" as const,
  sourceIds: [],
};
const blob = new Blob(["fixture-video"], { type: "video/mp4" });
const reservation = {
  complete: false,
  file: { id: "file-id" },
  uploadUrl: "https://fixture.invalid/upload",
  headers: { "Content-Type": "video/mp4" },
};
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
beforeEach(() => {
  setMediaAccount(null);
  setMediaAccount("member-a");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  setMediaAccount(null);
  vi.unstubAllGlobals();
});
it("does not finalize or report success after upload failure", async () => {
  fetchMock.mockResolvedValueOnce(response(reservation)).mockResolvedValueOnce(response({}, 403));
  await expect(uploadMemberFile(blob, input)).rejects.toThrow("업로드가 완료되지");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it("recovers a previously uploaded temporary file without generating another file", async () => {
  fetchMock
    .mockResolvedValueOnce(response(reservation))
    .mockResolvedValueOnce(response({}, 412))
    .mockResolvedValueOnce(response({ file: { id: "file-id", status: "ready" } }));
  expect(await uploadMemberFile(blob, input)).toMatchObject({ id: "file-id", status: "ready" });
  expect(JSON.parse(fetchMock.mock.calls[0]![1].body).file.requestId).toBe(input.requestId);
  expect(JSON.parse(fetchMock.mock.calls[2]![1].body)).toMatchObject({
    accountId: "member-a",
    action: "complete",
    id: "file-id",
  });
});
it("stops between reservation and S3 upload when the account changes", async () => {
  let resolve!: (value: Response) => void;
  fetchMock.mockImplementationOnce(
    () =>
      new Promise<Response>((done) => {
        resolve = done;
      }),
  );
  const pending = uploadMemberFile(blob, input);
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  setMediaAccount("member-b");
  resolve(response(reservation));
  await expect(pending).rejects.toThrow("계정이 바뀌어");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

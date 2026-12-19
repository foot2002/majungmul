/** The same video eligibility rule is used before caching, selecting and uploading. */
export function isOfficialVideo(blob: Blob | null | undefined): blob is Blob {
  return !!(blob && /^video\/mp4(;|$)/.test(blob.type) && blob.size > 0 && blob.size <= 100 * 1024 * 1024);
}

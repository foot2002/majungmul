// 마중물ON v2 아이콘 (시안 design/app 과 같은 모양). 24 격자, 선 아이콘.
// 사용: v2Icon('home', 22) → <svg> 문자열. 색은 currentColor라 부모 color를 따라가요.
export const V2_ICON_PATHS: Record<string, string> = {
  "home": "<path d=\"M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z\"/>",
  "chart": "<path d=\"M5 20V10M12 20V4M19 20v-7\"/>",
  "plus": "<path d=\"M12 5v14M5 12h14\"/>",
  "store": "<path d=\"M4 9l1.5-5h13L20 9M4 9h16v2a3 3 0 0 1-5.3 2 3 3 0 0 1-5.4 0A3 3 0 0 1 4 11zM5 13v7h14v-7M10 20v-4h4v4\"/>",
  "box": "<path d=\"M4 7.5L12 3l8 4.5v9L12 21l-8-4.5zM4 7.5l8 4.5 8-4.5M12 12v9\"/>",
  "camera": "<path d=\"M4 8h3l2-3h6l2 3h3v11H4z\"/><circle cx=\"12\" cy=\"13\" r=\"3.5\"/>",
  "image": "<rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"2\"/><circle cx=\"9\" cy=\"9\" r=\"1.6\"/><path d=\"M20 15l-4.5-4.5L6 20\"/>",
  "pencil": "<path d=\"M5 19l1-4L16 5l3 3L9 18zM14 7l3 3\"/>",
  "chev": "<path d=\"M9 5l7 7-7 7\"/>",
  "back": "<path d=\"M15 5l-7 7 7 7\"/>",
  "down": "<path d=\"M6 9l6 6 6-6\"/>",
  "search": "<circle cx=\"11\" cy=\"11\" r=\"6.5\"/><path d=\"M16 16l4 4\"/>",
  "star": "<path d=\"M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7L8.2 13.3l-4-3.7 5.4-.6z\"/>",
  "help": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M9.6 9.5a2.5 2.5 0 1 1 3.3 2.4c-.6.3-.9.8-.9 1.4v.4\"/><circle cx=\"12\" cy=\"16.8\" r=\".6\" fill=\"currentColor\"/>",
  "check": "<path d=\"M5 12.5l4.5 4.5L19 7.5\"/>",
  "clock": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 7.5V12l3 2\"/>",
  "link": "<path d=\"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1\"/>",
  "user": "<circle cx=\"12\" cy=\"8.5\" r=\"3.5\"/><path d=\"M5 20a7 7 0 0 1 14 0\"/>",
  "file": "<path d=\"M7 3h7l4 4v14H7zM14 3v4h4\"/>",
  "dl": "<path d=\"M12 4v11M7 10l5 5 5-5M5 20h14\"/>",
  "trash": "<path d=\"M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13\"/>",
  "more": "<circle cx=\"5\" cy=\"12\" r=\"1.6\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"12\" cy=\"12\" r=\"1.6\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"19\" cy=\"12\" r=\"1.6\" fill=\"currentColor\" stroke=\"none\"/>",
  "copy": "<rect x=\"8\" y=\"8\" width=\"12\" height=\"12\" rx=\"2\"/><path d=\"M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3\"/>",
  "text": "<path d=\"M5 6h14M5 11h14M5 16h9\"/>",
  "eye": "<path d=\"M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>",
  "lock": "<rect x=\"5\" y=\"11\" width=\"14\" height=\"9\" rx=\"2\"/><path d=\"M8 11V8a4 4 0 0 1 8 0v3\"/>",
  "card": "<rect x=\"3\" y=\"6\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M3 10h18\"/>",
  "bolt": "<path d=\"M13 3L5 14h6l-1 7 8-11h-6z\"/>",
  "menu": "<path d=\"M4 7h16M4 12h16M4 17h16\"/>",
  "x": "<path d=\"M6 6l12 12M18 6L6 18\"/>",
  "calendar": "<rect x=\"4\" y=\"5\" width=\"16\" height=\"15\" rx=\"2\"/><path d=\"M4 10h16M9 3v4M15 3v4\"/>",
  "msg": "<path d=\"M5 5h14v10H9l-4 4z\"/>",
  "face": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"9\" cy=\"10.5\" r=\".7\" fill=\"currentColor\"/><circle cx=\"15\" cy=\"10.5\" r=\".7\" fill=\"currentColor\"/><path d=\"M9 15c1.6 1.3 4.4 1.3 6 0\"/>",
  "play": "<path d=\"M8 5l11 7-11 7z\" fill=\"currentColor\" stroke=\"none\"/>",
  "gift": "<rect x=\"4\" y=\"9\" width=\"16\" height=\"11\" rx=\"1.5\"/><path d=\"M4 13h16M12 9v11M12 9c-2-4-6-4-6-1.5S9 9 12 9c3 0 6 0 6-1.5S14 5 12 9\"/>",
  "sparkle": "<path d=\"M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6z\"/>",
  "out": "<path d=\"M14 5h5v14h-5M10 8l-4 4 4 4M6 12h10\"/>",
  "map": "<path d=\"M12 21s-6-5.7-6-11a6 6 0 0 1 12 0c0 5.3-6 11-6 11z\"/><circle cx=\"12\" cy=\"10\" r=\"2.2\"/>",
  "phone": "<path d=\"M6 4h3l2 5-2 1.5a11 11 0 0 0 4.5 4.5L15 13l5 2v3a2 2 0 0 1-2 2A15 15 0 0 1 4 6a2 2 0 0 1 2-2z\"/>",
  "mail": "<rect x=\"3.5\" y=\"5.5\" width=\"17\" height=\"13\" rx=\"2\"/><path d=\"M4 7l8 6 8-6\"/>",
  "won": "<path d=\"M4 7l3 10 3-8 2 0 3 8 3-10M3 11h18M3 14h18\"/>",
  "tag": "<path d=\"M4 4h7l9 9-7 7-9-9z\"/><circle cx=\"8.5\" cy=\"8.5\" r=\"1.3\"/>",
  "settings": "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8\"/>",
  "book": "<path d=\"M5 4h9a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z\"/><path d=\"M5 17a3 3 0 0 1 3-3h9\"/>",
};

export function v2Icon(name: string, size = 22, strokeWidth = 1.9): string {
  const body = V2_ICON_PATHS[name];
  if (!body) return '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

import { createFileRoute } from "@tanstack/react-router";
import { NoticeListPage } from "@/site/notice-pages";

export const Route = createFileRoute("/notice/")({
  head: () => ({ meta: [{ title: "공지사항 · 마중물ON" }] }),
  component: NoticeListPage,
});

import { createFileRoute } from "@tanstack/react-router";
import { ManagePage } from "@/billing/screens";

export const Route = createFileRoute("/billing/")({
  head: () => ({ meta: [{ title: "요금제 관리 · 마중물ON" }] }),
  component: ManagePage,
});

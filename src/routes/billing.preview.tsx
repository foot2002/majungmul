import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/billing/preview")({
  component: function BillingPreviewRedirect() {
    if (typeof window !== "undefined") window.location.replace("/pricing");
    return null;
  },
});

import { useEffect } from "react";
import { syncUiVersion } from "@/majungmul/create-v2";

export function usePublicV2() {
  useEffect(() => {
    const on = syncUiVersion();
    document.body.classList.toggle("mj-v2-public", on);
    return () => document.body.classList.remove("mj-v2-public");
  }, []);
}

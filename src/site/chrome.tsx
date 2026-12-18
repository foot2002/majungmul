import { useEffect, useState } from "react";
import { installPublicHeader, publicHeaderMarkup, type HeaderCurrent } from "./header";
import { publicFooterMarkup } from "./footer";

export function PublicHeader({ current }: { current: HeaderCurrent }) {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    installPublicHeader();
    let stop = false;
    fetch("/api/auth/me", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => {
        if (!stop && data?.user) setSignedIn(true);
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, []);
  return (
    <div
      style={{ display: "contents" }}
      dangerouslySetInnerHTML={{ __html: publicHeaderMarkup({ current, signedIn }) }}
    />
  );
}

export function PublicFooter() {
  return (
    <div
      style={{ display: "contents" }}
      dangerouslySetInnerHTML={{ __html: publicFooterMarkup() }}
    />
  );
}

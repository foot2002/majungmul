import { useEffect, useState } from "react";
import { installPublicHeader, publicHeaderMarkup, type HeaderCurrent } from "./header";
import { publicFooterMarkup } from "./footer";

function talkPath(pathname: string) {
  return pathname === "/help" || pathname.startsWith("/help/") || pathname === "/notice" || pathname.startsWith("/notice/") || pathname === "/partners";
}

export function PublicHeader({ current }: { current: HeaderCurrent }) {
  const [signedIn, setSignedIn] = useState(false);
  const [talk, setTalk] = useState(current === "talk");
  useEffect(() => {
    installPublicHeader();
    setTalk(current === "talk" || talkPath(location.pathname));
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
  }, [current]);
  return (
    <div
      style={{ display: "contents" }}
      dangerouslySetInnerHTML={{ __html: publicHeaderMarkup({ current: talk ? "talk" : current, signedIn }) }}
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

"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// `/setup` has no step of its own. A client redirect keeps the bare URL from
// 404ing and also works in the static export, where server redirects do not.
export default function SetupIndexPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/setup/1");
  }, [router]);
  return null;
}

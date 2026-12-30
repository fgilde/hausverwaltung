"use client";

import { useEffect } from "react";

/** Browser-Titel aus der Überschrift der Seite, damit sich Tabs unterscheiden lassen. */
export function PageTitle() {
  useEffect(() => {
    const base = document.title;
    const apply = () => {
      const h1 = document.querySelector("#content h1")?.textContent?.trim();
      const title = h1 ? `${h1} · HaVeWa` : base;
      if (document.title !== title) document.title = title;
    };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(document.getElementById("content")!, { childList: true, subtree: true, characterData: true });
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, []);
  return null;
}

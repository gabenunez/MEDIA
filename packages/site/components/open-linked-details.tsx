"use client";

import { useEffect } from "react";

export function OpenLinkedDetails() {
  useEffect(() => {
    const reveal = () => {
      const target = document.getElementById(window.location.hash.slice(1));
      const details = target?.closest("details");
      if (!target || !details || details.open) return;

      // Direct fragment navigation reveals a closed detail, but client routing does not.
      details.open = true;
      target.scrollIntoView();
    };

    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);

  return null;
}

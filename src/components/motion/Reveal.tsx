"use client";

import { useEffect, useRef, useState } from "react";

type RevealState = "visible" | "hidden";

export function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Progressive enhancement: start visible so SSR, no-JS, and fallback
  // environments never hide content. Off-screen elements arm after mount.
  const [state, setState] = useState<RevealState>("visible");

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setState("visible");
      return;
    }

    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.96) {
      setState("visible");
      return;
    }

    setState("hidden");

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setState("visible");
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.05, rootMargin: "0px 0px -24px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      data-reveal={state}
      className={`jv-reveal ${state === "visible" ? "is-visible" : ""} ${className}`}
      style={state === "hidden" ? undefined : { transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

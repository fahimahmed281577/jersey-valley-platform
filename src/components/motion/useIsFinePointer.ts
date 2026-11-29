"use client";

import { useEffect, useState } from "react";

const FINE_POINTER_QUERY = "(hover: hover) and (pointer: fine)";

/**
 * True only on devices with both hover capability and a fine pointer
 * (traditional desktop mouse/trackpad). False during SSR and on touch devices,
 * so hover-only effects (sheen sweeps, hover zooms, parallax nudges) stay
 * disabled where they cannot be expressed.
 */
export function useIsFinePointer(): boolean {
  const [isFinePointer, setIsFinePointer] = useState(false);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(FINE_POINTER_QUERY);
    const update = () => setIsFinePointer(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return isFinePointer;
}

export default useIsFinePointer;

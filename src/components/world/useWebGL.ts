"use client";

import { useEffect, useState } from "react";

export function useWebGL(mode?: "auto" | "3d" | "2d") {
  const [supportedMode, setSupportedMode] = useState<string | null>(null);
  useEffect(() => {
    if (!mode || mode === "2d") return;
    try {
      const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: mode === "auto" });
      setSupportedMode(gl ? mode : null);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch { setSupportedMode(null); }
  }, [mode]);
  return !!mode && supportedMode === mode;
}

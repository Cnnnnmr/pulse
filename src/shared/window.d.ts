import type { api, platformInfo, pulse } from "../../preload";

declare global {
  interface Window {
    api: typeof api;
    pulse: typeof pulse;
    platformInfo: typeof platformInfo;
  }
}

export {};

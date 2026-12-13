import type { RendererBridge } from '../shared/api';

declare global {
  interface Window {
    loop: RendererBridge;
  }
}

export {};

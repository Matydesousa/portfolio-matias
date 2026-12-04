export interface AssetFetcher {
  fetch(input: Request | string | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface WorkerScheduledEvent {
  cron: string;
  scheduledTime: number;
}

export interface WorkerEnv {
  ASSETS: AssetFetcher;
  FINANZAS_PASSWORD?: string;
  FINANZAS_SESSION_SECRET?: string;
  FINANZAS_SESSION_TTL_SECONDS?: string;
}

export interface WorkerHandler {
  fetch(
    request: Request,
    env: WorkerEnv,
    ctx: WorkerExecutionContext,
  ): Promise<Response>;
  scheduled?(
    event: WorkerScheduledEvent,
    env: WorkerEnv,
    ctx: WorkerExecutionContext,
  ): Promise<void>;
}

export function getDefaultCache(): Cache | null {
  const cachesObj = globalThis.caches as unknown as
    { default?: Cache } | undefined;
  return cachesObj?.default ?? null;
}

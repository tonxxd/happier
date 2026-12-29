import { isTauriDesktop } from '@/utils/platform/tauri';
import { runtimeFetch } from '@/utils/system/runtimeFetch';

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as any).name === 'AbortError');
}

/**
 * Voice servers are often the user's own and need not accept requests from web pages (CORS). The
 * desktop app's page is one, so there the request leaves from the app itself, as it does on phones.
 */
async function sendVoiceRequest(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  if (!isTauriDesktop()) return runtimeFetch(input, init);
  const { fetch: desktopFetch } = await import('@tauri-apps/plugin-http');
  return desktopFetch(input, init);
}

export function resolveVoiceNetworkTimeoutMs(raw: unknown, fallbackMs: number): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : fallbackMs;
  return Math.max(1_000, Math.min(60_000, n));
}

export function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number,
  timeoutErrorCode: string,
): Promise<Response>;
export function fetchWithTimeout<T>(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number,
  timeoutErrorCode: string,
  readResponse: (response: Response) => Promise<T>,
): Promise<T>;
export async function fetchWithTimeout<T>(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number,
  timeoutErrorCode: string,
  readResponse?: (response: Response) => Promise<T>,
): Promise<Response | T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  // A caller signal (for example a playback stop) cancels the request; it is reported as an
  // AbortError, not as the timeout error code.
  const callerSignal = init?.signal ?? null;
  const onCallerAbort = () => controller.abort();
  if (callerSignal?.aborted) controller.abort();
  callerSignal?.addEventListener('abort', onCallerAbort);
  try {
    const response = await sendVoiceRequest(input, {
      ...(init ?? {}),
      signal: controller.signal,
    });
    // A body reader keeps timeout and caller cancellation attached until consumption ends.
    return readResponse ? await readResponse(response) : response;
  } catch (error) {
    // The desktop client reports a cancelled request as a plain error.
    if (callerSignal?.aborted) {
      throw isAbortError(error) ? error : Object.assign(new Error('The request was cancelled'), { name: 'AbortError' });
    }
    if (isAbortError(error) || controller.signal.aborted) {
      throw new Error(timeoutErrorCode);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

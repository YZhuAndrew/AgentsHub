import type { Agent as HttpAgent } from "http";
import http from "http";
import type { Agent as HttpsAgent } from "https";
import https from "https";
import { Readable } from "stream";
import net from "node:net";
import { safeStorage, session } from "electron";
import { HttpProxyAgent } from "http-proxy-agent";
import { HttpsProxyAgent } from "https-proxy-agent";
import { SocksProxyAgent } from "socks-proxy-agent";
import {
  ProxyAgent as UndiciProxyAgent,
  fetch as undiciFetch,
  type Dispatcher,
} from "undici";
import type DatabaseAdapter from "../database/sqlite";
import type { NetworkProxySettings } from "@agentshub/shared/types";
import { getUserDataPath } from "../runtime-paths";
import { readRendererSettingsWithAIRecovery } from "./renderer-ai-config-recovery";
import {
  buildProxyUrl,
  normalizeNetworkProxySettings,
  shouldBypassProxyForHostname,
} from "@agentshub/shared/utils/network-proxy";

type RequestAgent = HttpAgent | HttpsAgent;
type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = Parameters<typeof fetch>[1];

const PROXY_ENV_KEYS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
  "no_proxy",
] as const;

const originalProxyEnv = new Map(
  PROXY_ENV_KEYS.map((key) => [key, process.env[key]]),
);
const originalFetch = globalThis.fetch?.bind(globalThis);

let activeNetworkProxy = normalizeNetworkProxySettings(undefined);
let cachedProxyUrl: string | null = null;
let cachedHttpAgent: RequestAgent | undefined;
let cachedHttpsAgent: RequestAgent | undefined;
let cachedSocksAgent: RequestAgent | undefined;
let cachedFetchDispatcher: Dispatcher | undefined;

function resetAgentCache(): void {
  cachedProxyUrl = null;
  cachedHttpAgent = undefined;
  cachedHttpsAgent = undefined;
  cachedSocksAgent = undefined;
  cachedFetchDispatcher = undefined;
}

function setOrRestoreEnv(
  key: (typeof PROXY_ENV_KEYS)[number],
  value?: string,
): void {
  if (value === undefined) {
    const original = originalProxyEnv.get(key);
    if (original === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = original;
    }
    return;
  }

  process.env[key] = value;
}

function applyProxyEnvironment(settings: NetworkProxySettings): void {
  const proxyUrl = buildProxyUrl(settings);
  if (settings.mode === "direct") {
    for (const key of PROXY_ENV_KEYS) delete process.env[key];
    return;
  }
  if (settings.mode === "system") {
    for (const key of PROXY_ENV_KEYS) {
      setOrRestoreEnv(key);
    }
    return;
  }
  if (!proxyUrl) {
    for (const key of PROXY_ENV_KEYS) delete process.env[key];
    return;
  }

  for (const key of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"] as const) {
    setOrRestoreEnv(key, proxyUrl);
  }
  for (const key of ["http_proxy", "https_proxy", "all_proxy"] as const) {
    setOrRestoreEnv(key, proxyUrl);
  }
  setOrRestoreEnv("NO_PROXY", settings.bypass);
  setOrRestoreEnv("no_proxy", settings.bypass);
}

function getManualProxyUrlForTarget(targetUrl: URL): string | null {
  if (activeNetworkProxy.mode !== "manual") {
    return null;
  }
  if (
    shouldBypassProxyForHostname(targetUrl.hostname, activeNetworkProxy.bypass)
  ) {
    return null;
  }
  return buildProxyUrl(activeNetworkProxy);
}

function getCachedAgent<T extends RequestAgent>(
  proxyUrl: string,
  current: T | undefined,
  create: () => T,
): T {
  if (cachedProxyUrl !== proxyUrl) {
    resetAgentCache();
    cachedProxyUrl = proxyUrl;
  }
  return current ?? create();
}

export function getHttpRequestAgent(
  targetUrl: string | URL,
): RequestAgent | undefined {
  const parsedUrl =
    typeof targetUrl === "string" ? new URL(targetUrl) : targetUrl;
  const proxyUrl = getManualProxyUrlForTarget(parsedUrl);
  if (!proxyUrl) {
    return undefined;
  }

  if (activeNetworkProxy.protocol === "socks5") {
    cachedSocksAgent = getCachedAgent(
      proxyUrl,
      cachedSocksAgent,
      () => new SocksProxyAgent(proxyUrl) as unknown as RequestAgent,
    );
    return cachedSocksAgent;
  }

  if (parsedUrl.protocol === "https:") {
    cachedHttpsAgent = getCachedAgent(
      proxyUrl,
      cachedHttpsAgent,
      () => new HttpsProxyAgent(proxyUrl) as unknown as RequestAgent,
    );
    return cachedHttpsAgent;
  }

  cachedHttpAgent = getCachedAgent(
    proxyUrl,
    cachedHttpAgent,
    () => new HttpProxyAgent(proxyUrl) as unknown as RequestAgent,
  );
  return cachedHttpAgent;
}

function getFetchDispatcher(targetUrl: URL): Dispatcher | undefined {
  const proxyUrl = getManualProxyUrlForTarget(targetUrl);
  if (!proxyUrl || activeNetworkProxy.protocol === "socks5") {
    return undefined;
  }
  if (cachedProxyUrl !== proxyUrl) {
    resetAgentCache();
    cachedProxyUrl = proxyUrl;
  }
  cachedFetchDispatcher =
    cachedFetchDispatcher ?? new UndiciProxyAgent(proxyUrl);
  return cachedFetchDispatcher;
}

function getFetchUrl(input: FetchInput): URL | null {
  try {
    if (typeof input === "string" || input instanceof URL) {
      return new URL(input);
    }
    if (typeof Request !== "undefined" && input instanceof Request) {
      return new URL(input.url);
    }
  } catch {
    return null;
  }
  return null;
}

function getFetchMethod(input: FetchInput, init?: FetchInit): string {
  if (init?.method) {
    return init.method;
  }
  if (typeof Request !== "undefined" && input instanceof Request) {
    return input.method;
  }
  return "GET";
}

function getFetchHeaders(input: FetchInput, init?: FetchInit): Headers {
  const headers =
    typeof Request !== "undefined" && input instanceof Request
      ? new Headers(input.headers)
      : new Headers();
  if (init?.headers) {
    new Headers(init.headers).forEach((value, key) => {
      headers.set(key, value);
    });
  }
  return headers;
}

function headersToRequestObject(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

function headersToResponseObject(headers: http.IncomingHttpHeaders): Headers {
  const result = new Headers();
  for (const [key, value] of Object.entries(headers)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        result.append(key, item);
      }
      continue;
    }
    if (typeof value === "string") {
      result.set(key, value);
    }
  }
  return result;
}

async function normalizeFetchBody(
  body: unknown,
): Promise<Buffer | string | null> {
  if (body == null) {
    return null;
  }
  if (typeof body === "string") {
    return body;
  }
  if (Buffer.isBuffer(body)) {
    return body;
  }
  if (body instanceof URLSearchParams) {
    return body.toString();
  }
  if (body instanceof ArrayBuffer) {
    return Buffer.from(body);
  }
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }
  if (typeof Blob !== "undefined" && body instanceof Blob) {
    return Buffer.from(await body.arrayBuffer());
  }
  if (typeof ReadableStream !== "undefined" && body instanceof ReadableStream) {
    return Buffer.from(await new Response(body).arrayBuffer());
  }
  throw new Error("Unsupported fetch body for SOCKS5 proxy request");
}

async function getFetchBody(
  input: FetchInput,
  init?: FetchInit,
): Promise<Buffer | string | null> {
  if (init?.body != null) {
    return normalizeFetchBody(init.body);
  }
  if (
    typeof Request !== "undefined" &&
    input instanceof Request &&
    input.body
  ) {
    return Buffer.from(await input.clone().arrayBuffer());
  }
  return null;
}

function createAbortError(): Error {
  return new Error("The operation was aborted");
}

function createResponseFromIncomingMessage(
  response: http.IncomingMessage,
): Response {
  const status = response.statusCode ?? 200;
  const bodyAllowed = status !== 204 && status !== 304;
  if (!bodyAllowed) {
    response.resume();
  }
  const body = bodyAllowed
    ? (Readable.toWeb(response) as ReadableStream)
    : null;
  return new Response(body, {
    status,
    statusText: response.statusMessage,
    headers: headersToResponseObject(response.headers),
  });
}

async function fetchWithHttpRequestAgent(
  input: FetchInput,
  init?: FetchInit,
  redirectCount = 0,
): Promise<Response> {
  const targetUrl = getFetchUrl(input);
  if (!targetUrl) {
    throw new Error("Unsupported fetch input for proxy request");
  }

  const agent = getHttpRequestAgent(targetUrl);
  if (!agent) {
    if (!originalFetch) {
      throw new Error("fetch is not available in this runtime");
    }
    return originalFetch(input, init);
  }

  const method = getFetchMethod(input, init).toUpperCase();
  const body = await getFetchBody(input, init);
  const headers = getFetchHeaders(input, init);
  const client = targetUrl.protocol === "https:" ? https : http;

  return new Promise<Response>((resolve, reject) => {
    const signal = init?.signal;
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    const request = client.request(
      targetUrl,
      {
        method,
        headers: headersToRequestObject(headers),
        agent,
      },
      (response) => {
        const statusCode = response.statusCode ?? 0;
        const location = response.headers.location;
        const redirectMode = init?.redirect ?? "follow";
        if (
          statusCode >= 300 &&
          statusCode < 400 &&
          typeof location === "string" &&
          redirectMode !== "manual"
        ) {
          response.resume();
          if (redirectMode === "error") {
            reject(new Error(`Redirect blocked for ${targetUrl.href}`));
            return;
          }
          if (redirectCount >= 20) {
            reject(new Error("Too many redirects"));
            return;
          }
          const nextUrl = new URL(location, targetUrl).href;
          const nextInit = { ...init };
          if (
            statusCode === 303 ||
            ((statusCode === 301 || statusCode === 302) && method === "POST")
          ) {
            nextInit.method = "GET";
            nextInit.body = undefined;
          }
          void fetchWithHttpRequestAgent(nextUrl, nextInit, redirectCount + 1)
            .then(resolve)
            .catch(reject);
          return;
        }

        resolve(createResponseFromIncomingMessage(response));
      },
    );

    const abort = () => {
      request.destroy(createAbortError());
    };
    signal?.addEventListener("abort", abort, { once: true });
    request.on("error", (error) => {
      signal?.removeEventListener("abort", abort);
      reject(error);
    });
    request.on("close", () => {
      signal?.removeEventListener("abort", abort);
    });
    if (body != null) {
      request.write(body);
    }
    request.end();
  });
}

export async function fetchWithNetworkProxy(
  input: FetchInput,
  init?: FetchInit,
): Promise<Response> {
  const targetUrl = getFetchUrl(input);
  const dispatcher = targetUrl ? getFetchDispatcher(targetUrl) : undefined;
  if (
    targetUrl &&
    activeNetworkProxy.mode === "manual" &&
    activeNetworkProxy.protocol === "socks5"
  ) {
    return fetchWithHttpRequestAgent(input, init);
  }
  if (!dispatcher) {
    if (!originalFetch) {
      throw new Error("fetch is not available in this runtime");
    }
    return originalFetch(input, init);
  }

  return undiciFetch(input as Parameters<typeof undiciFetch>[0], {
    ...(init as Parameters<typeof undiciFetch>[1]),
    dispatcher,
  }) as unknown as Promise<Response>;
}

function applyGlobalFetch(settings: NetworkProxySettings): void {
  if (settings.mode === "manual") {
    globalThis.fetch = fetchWithNetworkProxy as typeof fetch;
    return;
  }
  if (originalFetch) {
    globalThis.fetch = originalFetch as typeof fetch;
  }
}

function buildElectronProxyRules(
  settings: NetworkProxySettings,
): string | undefined {
  const proxyUrl = buildProxyUrl(settings);
  if (!proxyUrl) {
    return undefined;
  }
  return proxyUrl;
}

export async function applyElectronSessionProxy(
  settings: NetworkProxySettings,
  targetSession = session.defaultSession,
): Promise<void> {
  if (settings.mode === "direct") {
    await targetSession.setProxy({ mode: "direct" });
    return;
  }

  if (settings.mode === "system") {
    await targetSession.setProxy({ mode: "system" });
    return;
  }

  const proxyRules = buildElectronProxyRules(settings);
  if (!proxyRules) {
    await targetSession.setProxy({ mode: "direct" });
    return;
  }

  await targetSession.setProxy({
    mode: "fixed_servers",
    proxyRules,
    proxyBypassRules: settings.bypass,
  });
}

export async function applyNetworkProxySettings(
  value: unknown,
): Promise<NetworkProxySettings> {
  const settings = normalizeNetworkProxySettings(value);
  activeNetworkProxy = settings;
  resetAgentCache();
  applyProxyEnvironment(settings);
  applyGlobalFetch(settings);

  try {
    await applyElectronSessionProxy(settings);
  } catch (error) {
    console.warn("Failed to apply Electron proxy settings:", error);
  }

  return settings;
}

export function getActiveNetworkProxySettings(): NetworkProxySettings {
  return activeNetworkProxy;
}

/**
 * Apply the network proxy stored by the renderer settings DB, falling back to
 * the raw settings row when the canonical recovery migration has not run yet.
 */
export async function applyStoredNetworkProxySettings(
  db: DatabaseAdapter.Database,
): Promise<void> {
  const canonical = await readRendererSettingsWithAIRecovery({
    activeRoot: getUserDataPath(),
    encryption: safeStorage,
  });
  if (canonical.migrationComplete) {
    await applyNetworkProxySettings(canonical.settings.networkProxy);
    return;
  }
  const row = db
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get("networkProxy") as { value: string } | undefined;
  let value: unknown;
  if (row) {
    try {
      value = JSON.parse(row.value);
    } catch {
      value = undefined;
    }
  }
  await applyNetworkProxySettings(value);
}

const GIT_PROXY_ENV_KEYS = [
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "ALL_PROXY",
  "https_proxy",
  "http_proxy",
  "all_proxy",
] as const;

const DEFAULT_LOCAL_PROXY_PORTS = [7890, 7897, 1087, 1080, 8118, 10809];
const DEFAULT_LOCAL_PROXY_PROBE_TIMEOUT_MS = 300;

/**
 * Parse an Electron `session.resolveProxy` PAC-style response
 * ("PROXY host:port", "HTTPS PROXY host:port", "SOCKS5 host:port", "DIRECT")
 * into a proxy URL usable by git/HTTP clients, or null for direct
 * connections and unparseable responses.
 */
export function parseResolveProxyString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /^direct\b/i.test(trimmed)) {
    return null;
  }
  const firstEntry = trimmed.split(";")[0]?.trim() ?? "";
  const match = /^(?:(?:HTTPS|HTTP)\s+PROXY|PROXY|SOCKS5|SOCKS)\s+(\S+)$/i.exec(
    firstEntry,
  );
  if (!match) {
    return null;
  }
  const scheme = /^socks/i.test(match[0]) ? "socks5" : "http";
  return `${scheme}://${match[1]}`;
}

async function resolveSystemProxyUrl(targetUrl: string): Promise<string | null> {
  try {
    const raw = await session.defaultSession.resolveProxy(targetUrl);
    return parseResolveProxyString(raw);
  } catch (error) {
    console.warn("Failed to resolve system proxy for git spawn:", error);
    return null;
  }
}

function buildGitProxyEnv(proxyUrl: string, bypass: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of GIT_PROXY_ENV_KEYS) {
    env[key] = proxyUrl;
  }
  if (bypass) {
    env.NO_PROXY = bypass;
    env.no_proxy = bypass;
  }
  return env;
}

/**
 * Proxy environment variables to inject into spawned git processes. Unlike
 * the ambient process env (which `applyProxyEnvironment` restores to its
 * original state in system mode), this resolves the effective proxy for the
 * target explicitly: manual settings win, system mode resolves the session
 * proxy, direct mode adds nothing.
 */
export async function buildGitSpawnEnv(
  targetUrl?: string,
): Promise<NodeJS.ProcessEnv> {
  const target = targetUrl ?? "https://github.com";

  if (activeNetworkProxy.mode === "manual") {
    let parsedTarget: URL | null = null;
    try {
      parsedTarget = new URL(target);
    } catch {
      parsedTarget = null;
    }
    const proxyUrl = parsedTarget
      ? getManualProxyUrlForTarget(parsedTarget)
      : buildProxyUrl(activeNetworkProxy);
    if (!proxyUrl) {
      return {};
    }
    return buildGitProxyEnv(proxyUrl, activeNetworkProxy.bypass);
  }

  if (activeNetworkProxy.mode === "system") {
    const proxyUrl = await resolveSystemProxyUrl(target);
    if (!proxyUrl) {
      return {};
    }
    return buildGitProxyEnv(proxyUrl, "");
  }

  return {};
}

export interface DetectLocalProxyOptions {
  host?: string;
  timeoutMs?: number;
}

/**
 * Probe common local proxy ports on the loopback interface and return the
 * first reachable endpoint as an HTTP proxy URL, or null when nothing
 * accepts a connection. Heuristic only: callers surface the result as a
 * suggestion, never as an automatic configuration change.
 */
export async function detectLocalProxy(
  portCandidates: number[] = DEFAULT_LOCAL_PROXY_PORTS,
  options?: DetectLocalProxyOptions,
): Promise<string | null> {
  const host = options?.host ?? "127.0.0.1";
  const timeoutMs = options?.timeoutMs ?? DEFAULT_LOCAL_PROXY_PROBE_TIMEOUT_MS;
  for (const port of portCandidates) {
    if (await probeLocalProxyPort(host, port, timeoutMs)) {
      return `http://${host}:${port}`;
    }
  }
  return null;
}

function probeLocalProxyPort(
  host: string,
  port: number,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (result: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
    socket.connect(port, host);
  });
}

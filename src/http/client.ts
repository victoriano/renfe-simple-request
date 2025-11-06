import { CookieJar } from "./cookieJar";

const DEFAULT_HEADERS: Record<string, string> = {
  "accept-language": "es-ES,es;q=0.9,en;q=0.8",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
};

type FetchFn = (input: RequestInfo, init?: RequestInit) => Promise<Response>;

export interface HttpClientOptions {
  userAgent?: string;
  maxRetries?: number;
  retryBackoffMs?: number;
  fetch?: FetchFn;
}

export class HttpClient {
  private readonly fetchFn: FetchFn;

  private readonly maxRetries: number;

  private readonly retryBackoffMs: number;

  private readonly userAgent: string | undefined;

  constructor(private readonly jar: CookieJar, options: HttpClientOptions = {}) {
    this.fetchFn = options.fetch ?? fetch;
    this.maxRetries = options.maxRetries ?? 3;
    this.retryBackoffMs = options.retryBackoffMs ?? 1_000;
    this.userAgent = options.userAgent;
  }

  async get(url: string, init: RequestInit = {}): Promise<Response> {
    return this.request(url, { ...init, method: "GET" });
  }

  async post(url: string, init: RequestInit = {}): Promise<Response> {
    return this.request(url, { ...init, method: "POST" });
  }

  async postForm(url: string, form: Record<string, string>, init: RequestInit = {}): Promise<Response> {
    const params = new URLSearchParams(form);
    const headers = new Headers(init.headers ?? {});
    headers.set("content-type", "application/x-www-form-urlencoded");
    return this.post(url, {
      ...init,
      body: params.toString(),
      headers,
    });
  }

  async request(url: string, init: RequestInit): Promise<Response> {
    let attempt = 0;
    let lastError: unknown;

    while (attempt <= this.maxRetries) {
      try {
        const headers = this.prepareHeaders(init.headers);
        const response = await this.fetchFn(url, { ...init, headers });
        this.jar.addFromResponse(response);

        if (!response.ok && this.shouldRetry(response.status) && attempt < this.maxRetries) {
          await this.delay(attempt);
          attempt += 1;
          continue;
        }

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} ${response.statusText} for ${url}`);
        }

        return response;
      } catch (error) {
        lastError = error;
        if (attempt >= this.maxRetries) {
          throw error;
        }
        await this.delay(attempt);
        attempt += 1;
      }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private prepareHeaders(headers: HeadersInit | undefined): HeadersInit {
    const base: HeadersInit = {
      ...DEFAULT_HEADERS,
    };
    if (this.userAgent) {
      (base as Record<string, string>)["user-agent"] = this.userAgent;
    }

    if (headers instanceof Headers) {
      headers.forEach((value, key) => {
        (base as Record<string, string>)[key] = value;
      });
    } else if (Array.isArray(headers)) {
      headers.forEach(([key, value]) => {
        (base as Record<string, string>)[key] = value;
      });
    } else if (headers) {
      Object.assign(base as Record<string, string>, headers);
    }

    return this.jar.apply(base);
  }

  private async delay(attempt: number) {
    const ms = this.retryBackoffMs * Math.max(1, attempt + 1);
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  private shouldRetry(status: number): boolean {
    return status >= 500 || status === 429 || status === 408;
  }
}


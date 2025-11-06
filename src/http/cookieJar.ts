export class CookieJar {
  private readonly jar = new Map<string, string>();

  constructor(initial?: Record<string, string>) {
    if (initial) {
      Object.entries(initial).forEach(([key, value]) => this.jar.set(key, value));
    }
  }

  addFromResponse(response: Response) {
    const header = response.headers;
    if (!header) return;
    const setCookie = (header as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    let cookies: string[] | undefined;
    if (typeof setCookie === "function") {
      cookies = setCookie();
    }
    if (!cookies || cookies.length === 0) {
      cookies = this.extractFromHeaders(header);
    }
    if (!cookies) return;
    cookies.forEach((cookie) => this.store(cookie));
  }

  set(name: string, value: string) {
    this.jar.set(name, value);
  }

  get(name: string): string | undefined {
    return this.jar.get(name);
  }

  apply(headers: HeadersInit = {}): HeadersInit {
    const cookieHeader = this.serialize();
    if (!cookieHeader) return headers;

    if (headers instanceof Headers) {
      headers.set("cookie", cookieHeader);
      return headers;
    }

    if (Array.isArray(headers)) {
      return [...headers, ["cookie", cookieHeader]];
    }

    return {
      ...headers,
      cookie: cookieHeader,
    };
  }

  serialize(): string {
    return Array.from(this.jar.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }

  private extractFromHeaders(headers: Headers): string[] {
    const rawMethod = (headers as unknown as { raw?: () => Record<string, string[]> }).raw;
    if (typeof rawMethod === "function") {
      const rawHeaders = rawMethod.call(headers);
      if (rawHeaders && rawHeaders["set-cookie"]) {
        return rawHeaders["set-cookie"].map((cookie) => cookie.trim());
      }
    }

    const headerValue = headers.get("set-cookie");
    if (headerValue) {
      return headerValue.split(/,(?=\s*[A-Za-z0-9_-]+=)/g).map((cookie) => cookie.trim());
    }

    const out: string[] = [];
    if (typeof headers.forEach === "function") {
      headers.forEach((value, key) => {
        if (key.toLowerCase() === "set-cookie") {
          if (Array.isArray(value)) {
            value.forEach((entry) => out.push(entry));
          } else {
            out.push(value);
          }
        }
      });
    }
    return out;
  }

  private store(raw: string) {
    const [pair] = raw.split(";");
    if (!pair) return;
    const index = pair.indexOf("=");
    if (index === -1) return;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (!name) return;
    this.jar.set(name, value);
  }
}


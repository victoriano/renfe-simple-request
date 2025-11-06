import { CookieJar } from "./cookieJar";
import { HttpClient } from "./client";

const DWR_BASE_URL = "https://venta.renfe.com/vol/dwr/call/plaincall/";

export class DwrClient {
  private scriptSessionId?: string;

  private dwrSessionId?: string;

  private pageId?: string;

  private batchId = 0;

  private readonly instanceId = 0;

  constructor(private readonly http: HttpClient, private readonly jar: CookieJar) {}

  async call<T>(pagePath: string, scriptName: string, methodName: string, params: unknown[] = []): Promise<T> {
    await this.ensureSession(pagePath);

    const httpSessionId = this.jar.get("JSESSIONID") ?? "";
    const builder = new DwrRequestBuilder(this.batchId);
    params.forEach((param) => builder.addParam(param));

    const bodyLines = [
      `callCount=1`,
      `page=${encodeURIComponent(pagePath)}`,
      `httpSessionId=${httpSessionId}`,
      `scriptSessionId=${this.scriptSessionId ?? ""}`,
      `windowName=`,
      `c0-scriptName=${scriptName}`,
      `c0-methodName=${methodName}`,
      `c0-id=0`,
      ...builder.entries(),
      `batchId=${this.batchId}`,
      `instanceId=${this.instanceId}`,
    ];

    this.batchId += 1;

    const response = await this.http.post(`${DWR_BASE_URL}${scriptName}.${methodName}.dwr`, {
      headers: {
        "content-type": "text/plain",
      },
      body: bodyLines.join("\n"),
    });

    const text = await response.text();
    return parseDwrResponse<T>(text);
  }

  private async ensureSession(pagePath: string) {
    if (this.scriptSessionId && this.pageId && this.dwrSessionId) return;

    const httpSessionId = this.jar.get("JSESSIONID") ?? "";
    const body = [
      "callCount=1",
      `page=${encodeURIComponent(pagePath)}`,
      `httpSessionId=${httpSessionId}`,
      "scriptSessionId=",
      "windowName=",
      "c0-scriptName=__System",
      "c0-methodName=generateId",
      "c0-id=0",
      "batchId=0",
      `instanceId=${this.instanceId}`,
    ].join("\n");

    const response = await this.http.post(`${DWR_BASE_URL}__System.generateId.dwr`, {
      headers: {
        "content-type": "text/plain",
      },
      body,
    });

    const text = await response.text();
    const id = extractSessionId(text);
    if (!id) {
      throw new Error("Unable to obtain DWR session id");
    }
    this.dwrSessionId = id;
    this.pageId = generatePageId();
    this.scriptSessionId = `${id}/${this.pageId}`;
    this.batchId = 1;

    if (!this.jar.get("DWRSESSIONID")) {
      this.jar.set("DWRSESSIONID", id);
    }
  }
}

function extractSessionId(text: string): string | null {
  const match = text.match(/handleCallback\("0","0","([^"\\]+)"\)/);
  return match ? match[1] : null;
}

function generatePageId(): string {
  return `${tokenify(Date.now())}-${tokenify(Math.floor(Math.random() * 1e16))}`;
}

function tokenify(number: number): string {
  const charmap = "1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ*$";
  let remainder = Math.floor(number);
  if (remainder <= 0) return "";
  const buffer: string[] = [];
  while (remainder > 0) {
    buffer.push(charmap.charAt(remainder & 0x3f));
    remainder = Math.floor(remainder / 64);
  }
  return buffer.join("");
}

class DwrRequestBuilder {
  private readonly map = new Map<string, string>();

  private paramIndex = 0;

  private valueIndex = 0;

  constructor(private readonly callIndex: number) {}

  addParam(value: unknown) {
    const name = `${this.prefix()}param${this.paramIndex}`;
    this.paramIndex += 1;
    this.serialize(value, name, 0);
  }

  entries(): string[] {
    return Array.from(this.map.entries()).map(([key, value]) => `${key}=${value}`);
  }

  private prefix(): string {
    return `c${this.callIndex}-`;
  }

  private serialize(value: unknown, name: string, depth: number) {
    if (value === null || value === undefined) {
      this.map.set(name, "null:null");
      return;
    }

    if (typeof value === "boolean") {
      this.map.set(name, `boolean:${value}`);
      return;
    }

    if (typeof value === "number") {
      this.map.set(name, `number:${value}`);
      return;
    }

    if (typeof value === "string") {
      this.map.set(name, `string:${encodeURIComponent(value)}`);
      return;
    }

    if (Array.isArray(value)) {
      const parts: string[] = [];
      value.forEach((item) => {
        this.valueIndex += 1;
        const child = `${this.prefix()}e${this.valueIndex}`;
        this.serialize(item, child, depth + 1);
        parts.push(`reference:${child}`);
      });
      this.map.set(name, `Array:[${parts.join(", ")}]`);
      return;
    }

    if (typeof value === "object") {
      const entries: string[] = [];
      Object.entries(value as Record<string, unknown>).forEach(([key, val]) => {
        this.valueIndex += 1;
        const child = `${this.prefix()}e${this.valueIndex}`;
        this.serialize(val, child, depth + 1);
        entries.push(`${encodeURIComponent(key)}:reference:${child}`);
      });
      this.map.set(name, `Object_Object:{${entries.join(", ")}}`);
      return;
    }

    throw new Error(`Unsupported DWR parameter type at depth ${depth}: ${typeof value}`);
  }
}

export function parseDwrResponse<T>(text: string): T {
  const exceptionMatch = text.match(/handleException\([^,]+,[^,]+,([\s\S]+?)\);/);
  if (exceptionMatch) {
    const payload = sanitizeJsonLike(exceptionMatch[1]);
    const error = JSON.parse(payload);
    const message = error.message ?? error.localizedMessage ?? "DWR call failed";
    throw new Error(message);
  }

  const callbackMatch = text.match(/handleCallback\("[^"]+","[^"]+",([\s\S]+?)\);/);
  if (!callbackMatch) {
    throw new Error("Unable to parse DWR response payload");
  }

  const payload = sanitizeJsonLike(callbackMatch[1]);
  return JSON.parse(payload) as T;
}

function sanitizeJsonLike(payload: string): string {
  return payload.trim().replace(/([,{])\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/g, (match, prefix, key) => `${prefix}"${key}":`);
}


import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';

const allowAllRateLimiter = {
  async limit(_options: { key: string }): Promise<{ success: boolean }> {
    return { success: true };
  },
};

const unavailableEmail = {
  async send(_message: unknown): Promise<void> {
    throw new Error('Email sending is unavailable in the native Astro preview.');
  },
};

const execFileAsync = promisify(execFile);

interface RemoteD1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1Meta;
}

function sqlLiteral(value: unknown): string {
  if (value === null) return 'NULL';
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`;
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    const bytes = value instanceof ArrayBuffer
      ? new Uint8Array(value)
      : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return `X'${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}'`;
  }
  throw new TypeError(`Unsupported remote D1 binding value: ${typeof value}.`);
}

function bindSql(sql: string, params: unknown[]): string {
  let bound = '';
  let parameter = 0;
  let quote: "'" | '"' | '`' | null = null;
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    if (quote) {
      bound += character;
      if (character === quote) {
        if (sql[index + 1] === quote) {
          bound += sql[index + 1];
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (character === "'" || character === '"' || character === '`') {
      quote = character;
      bound += character;
      continue;
    }
    if (character === '?') {
      if (parameter >= params.length) throw new RangeError('Remote D1 statement is missing a bound value.');
      bound += sqlLiteral(params[parameter]);
      parameter += 1;
      continue;
    }
    bound += character;
  }
  if (parameter !== params.length) throw new RangeError('Remote D1 statement has unused bound values.');
  return bound;
}

async function executeRemoteD1(statements: RemoteD1Statement[]): Promise<RemoteD1Result[]> {
  const command = statements.map((statement) => bindSql(statement.sql, statement.params)).join(';\n');
  try {
    const { stdout } = await execFileAsync(
      resolve(process.cwd(), 'node_modules/.bin/wrangler'),
      ['d1', 'execute', 'extractor', '--remote', '--command', command, '--json'],
      { cwd: process.cwd(), maxBuffer: 10 * 1024 * 1024 },
    );
    const results = JSON.parse(stdout) as RemoteD1Result[];
    if (!Array.isArray(results) || results.length !== statements.length || results.some((result) => !result.success)) {
      throw new Error('Cloudflare returned an incomplete D1 result.');
    }
    return results;
  } catch (error) {
    throw new Error('Remote D1 query failed. Verify the local Wrangler login with `bunx wrangler whoami`.', { cause: error });
  }
}

class RemoteD1Statement {
  constructor(
    readonly sql: string,
    readonly params: unknown[] = [],
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new RemoteD1Statement(this.sql, values) as unknown as D1PreparedStatement;
  }

  async first<T = unknown>(column?: string): Promise<T | null> {
    const result = (await executeRemoteD1([this]))[0];
    const row = result.results[0] as T | undefined;
    if (row === undefined) return null;
    if (column === undefined) return row;
    return (row as Record<string, T>)[column] ?? null;
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return (await executeRemoteD1([this]))[0] as D1Result<T>;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return (await executeRemoteD1([this]))[0] as D1Result<T>;
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const rows = (await executeRemoteD1([this]))[0].results;
    const columnNames = Object.keys(rows[0] ?? {});
    const values = rows.map((row) => columnNames.map((column) => (row as Record<string, unknown>)[column])) as T[];
    return (options?.columnNames ? [columnNames, ...values] : values) as T[];
  }
}

const remoteD1 = {
  prepare(sql: string): D1PreparedStatement {
    return new RemoteD1Statement(sql) as unknown as D1PreparedStatement;
  },
  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const prepared = statements.map((statement) => {
      if (!(statement instanceof RemoteD1Statement)) {
        throw new TypeError('Native development can only batch statements prepared by env.DB.');
      }
      return statement;
    });
    return executeRemoteD1(prepared) as Promise<D1Result<T>[]>;
  },
  async exec(query: string): Promise<D1ExecResult> {
    const results = await executeRemoteD1([new RemoteD1Statement(query)]);
    return {
      count: results.length,
      duration: results.reduce((total, result) => total + Number(result.meta.duration ?? 0), 0),
    };
  },
  async dump(): Promise<ArrayBuffer> {
    throw new Error('Remote D1 dumps are unavailable in the native Astro preview.');
  },
} as D1Database;

/** Development-only substitute for Cloudflare's virtual bindings module. */
export const env = {
  DB: remoteD1,
  EXTRACT_RATE_LIMITER: allowAllRateLimiter,
  BROWSER_RATE_LIMITER: allowAllRateLimiter,
  CONTACT_RATE_LIMITER: allowAllRateLimiter,
  CONTACT_EMAIL: unavailableEmail,
  ACCOUNT_EMAIL: unavailableEmail,
  GETX_API_KEY: process.env.GETX_API_KEY || '',
  GITHUB_ACCESS_TOKEN: process.env.GITHUB_ACCESS_TOKEN || '',
  STACK_EXCHANGE_API_KEY: process.env.STACK_EXCHANGE_API_KEY || '',
  // Cloudflare's documented always-pass keys keep the local visual preview
  // deterministic without loading production credentials into client code.
  TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
};

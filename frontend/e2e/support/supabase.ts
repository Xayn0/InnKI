/**
 * A stand-in for Supabase: accounts with passwords, Google and email links, and the tables the app
 * reads and writes. Codes work as they do there, only together with the secret of the browser that
 * asked for them (PKCE).
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Page, Request, Route } from '@playwright/test';

/** Does not exist, so a request that is not stubbed fails instead of reaching a real server. */
export const SUPABASE_URL = 'http://supabase.innki.test';

const HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': '*',
  'x-supabase-api-version': '2024-01-01',
};

interface Account {
  id: string;
  email: string;
  password: string | null;
  isConfirmed: boolean;
  providers: string[];
}

type Row = Record<string, unknown>;

/** An email with a link, as the user would find it in their inbox. */
export interface Email {
  to: string;
  link: string;
}

interface FakeSupabaseOptions {
  isGoogleEnabled?: boolean;
  mustConfirmEmail?: boolean;
  /** Otherwise everyone has already said that the developer may not read their notes. */
  asksAboutNotes?: boolean;
}

/** Where Google keeps profile pictures. */
export const PICTURE_URL = 'https://lh3.googleusercontent.com/a/ada';

export class FakeSupabase {
  readonly accounts: Account[] = [];
  readonly inbox: Email[] = [];
  readonly documents: Row[] = [];
  readonly documentVersions: Row[] = [];
  readonly deletedDocuments: Row[] = [];
  readonly deletedFolders: Row[] = [];
  /** When true, history and trash tables return PGRST205 as if the DB were not migrated yet. */
  isHistoryUnavailable = false;
  /** What users have answered about reading their notes, and who is on the waitlist. */
  readonly readingPermissions: Row[] = [];
  readonly waitlist: Row[] = [];
  /** What the user does at Google: sign in with this address, or cancel. */
  atGoogle: string | 'cancel' = 'ada@example.com';
  private readonly profiles: Row[] = [];
  private readonly folders: Row[] = [];
  private readonly files = new Map<string, { body: Buffer; contentType: string }>();
  private readonly codes = new Map<string, { accountId: string; challenge: string }>();
  /** The links in the emails that nobody has opened yet. */
  private readonly links = new Map<string, { account: Account; back: URL; challenge: string }>();
  private readonly options: FakeSupabaseOptions;
  private lastTime = 0;

  constructor(options: FakeSupabaseOptions = {}) {
    this.options = options;
  }

  /** Call it for every page that should reach this Supabase, also in another browser. */
  async serve(page: Page): Promise<void> {
    await page.route(`${SUPABASE_URL}/auth/v1/**`, (route) => this.handleAuth(route));
    await page.route(`${SUPABASE_URL}/rest/v1/**`, (route) => this.handleTable(route));
    await page.route(`${SUPABASE_URL}/storage/v1/**`, (route) => this.handleStorage(route));
  }

  addAccount(email: string, password: string | null, provider = 'email'): Account {
    const account = { id: randomUUID(), email, password, isConfirmed: true, providers: [provider] };
    this.accounts.push(account);
    const picture = provider === 'google' ? PICTURE_URL : null;
    this.profiles.push({ id: account.id, display_name: null, avatar_url: picture });
    if (!this.options.asksAboutNotes) {
      this.readingPermissions.push({ user_id: account.id, is_granted: false, text_version: 1 });
    }
    return account;
  }

  /** The link in the latest email. */
  lastLink(): string {
    const email = this.inbox.at(-1);
    if (!email) throw new Error('No email was sent.');
    return email.link;
  }

  private async handleAuth(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    const body = (request.postDataJSON() ?? {}) as Record<string, string>;
    switch (`${request.method()} ${url.pathname.replace('/auth/v1', '')}`) {
      case 'GET /settings':
        return json(route, 200, { external: { google: this.options.isGoogleEnabled ?? false } });
      case 'GET /authorize':
        return this.visitGoogle(route, url.searchParams);
      case 'GET /verify':
        return this.openLink(route, url.searchParams.get('token') ?? '');
      case 'POST /signup':
        return this.signUp(route, url, body);
      case 'POST /resend':
      case 'POST /recover': {
        const account = this.find(body.email);
        if (account) this.sendLink(account, url, body);
        return json(route, 200, {});
      }
      case 'POST /token':
        return this.grant(route, url.searchParams.get('grant_type'), body);
      case 'PUT /user': {
        const account = this.signedIn(request);
        if (!account) return json(route, 401, { code: 'bad_jwt' });
        account.password = body.password ?? account.password;
        return json(route, 200, toUser(account));
      }
      case 'POST /logout':
        return route.fulfill({ status: 204, headers: HEADERS });
      default:
        return json(route, 404, { code: 'not_found' });
    }
  }

  /** Google itself is left out: the browser goes straight back to the app, as if the user had chosen. */
  private async visitGoogle(route: Route, params: URLSearchParams): Promise<void> {
    const back = new URL(params.get('redirect_to') ?? '');
    if (this.atGoogle === 'cancel') {
      back.searchParams.set('error', 'access_denied');
      back.searchParams.set('error_description', 'The user denied the request');
      back.hash = 'error=access_denied';
    } else {
      const account = this.find(this.atGoogle) ?? this.addAccount(this.atGoogle, null, 'google');
      back.searchParams.set('code', this.issueCode(account, params.get('code_challenge') ?? ''));
    }
    await sendTo(route, back);
  }

  /** A link works once. It confirms the address wherever it is opened. */
  private async openLink(route: Route, token: string): Promise<void> {
    const link = this.links.get(token);
    this.links.delete(token);
    if (!link) return json(route, 403, { code: 'otp_expired' });
    link.account.isConfirmed = true;
    link.back.searchParams.set('code', this.issueCode(link.account, link.challenge));
    await sendTo(route, link.back);
  }

  private signUp(route: Route, url: URL, body: Record<string, string>): Promise<void> {
    const { email = '', password = '' } = body;
    const existing = this.find(email);
    if (!this.options.mustConfirmEmail) {
      if (existing) return json(route, 422, { code: 'user_already_exists' });
      return json(route, 200, toSession(this.addAccount(email, password)));
    }
    // The same answer in both cases, but no email for an address that has an account.
    if (existing?.isConfirmed)
      return json(route, 200, { ...toUser(existing), id: randomUUID(), identities: [] });
    // Signing up again before confirming sends a new link, but the first password stays.
    const account = existing ?? this.addAccount(email, password);
    account.isConfirmed = false;
    this.sendLink(account, url, body);
    return json(route, 200, toUser(account));
  }

  private grant(route: Route, type: string | null, body: Record<string, string>): Promise<void> {
    if (type === 'pkce') {
      const code = this.codes.get(body.auth_code ?? '');
      this.codes.delete(body.auth_code ?? '');
      const challenge = createHash('sha256')
        .update(body.code_verifier ?? '')
        .digest('base64url');
      const account = this.accounts.find(({ id }) => id === code?.accountId);
      if (!account || code?.challenge !== challenge) {
        return json(route, 400, { code: 'bad_code_verifier' });
      }
      return json(route, 200, toSession(account));
    }
    const account = this.find(body.email);
    if (!account || account.password !== body.password) {
      return json(route, 400, { code: 'invalid_credentials' });
    }
    if (!account.isConfirmed) return json(route, 400, { code: 'email_not_confirmed' });
    return json(route, 200, toSession(account));
  }

  private sendLink(account: Account, url: URL, body: Record<string, string>): void {
    const token = randomUUID();
    const back = new URL(url.searchParams.get('redirect_to') ?? '');
    this.links.set(token, { account, back, challenge: body.code_challenge ?? '' });
    this.inbox.push({
      to: account.email,
      link: `${SUPABASE_URL}/auth/v1/verify?token=${token}`,
    });
  }

  private issueCode(account: Account, challenge: string): string {
    const code = randomUUID();
    this.codes.set(code, { accountId: account.id, challenge });
    return code;
  }

  /** No two changes have the same time, as in Postgres, which counts microseconds. */
  private nextTime(): string {
    this.lastTime = Math.max(Date.now(), this.lastTime + 1);
    return new Date(this.lastTime).toISOString();
  }

  private find(email: string | undefined): Account | undefined {
    return this.accounts.find((account) => account.email === email);
  }

  private signedIn(request: Request): Account | undefined {
    const token = request.headers().authorization?.replace('Bearer ', '') ?? '';
    const claims = Buffer.from(token.split('.')[1] ?? '', 'base64url').toString() || '{}';
    const { sub } = JSON.parse(claims) as { sub?: string };
    return this.accounts.find(({ id }) => id === sub);
  }

  /** The rows of a table, and the column that says whose they are. */
  private open(table: string): { rows: Row[]; ownerColumn: string } {
    switch (table) {
      case 'profiles':
        return { rows: this.profiles, ownerColumn: 'id' };
      case 'folders':
        return { rows: this.folders, ownerColumn: 'owner_id' };
      case 'documents':
        return { rows: this.documents, ownerColumn: 'owner_id' };
      case 'document_versions':
        return { rows: this.documentVersions, ownerColumn: 'owner_id' };
      case 'deleted_documents':
        return { rows: this.deletedDocuments, ownerColumn: 'owner_id' };
      case 'deleted_folders':
        return { rows: this.deletedFolders, ownerColumn: 'owner_id' };
      case 'reading_permissions':
        return { rows: this.readingPermissions, ownerColumn: 'user_id' };
      case 'pro_waitlist':
        return { rows: this.waitlist, ownerColumn: 'user_id' };
      default:
        throw new Error(`There is no table called ${table}.`);
    }
  }

  /** Just enough of PostgREST: basic filters, inserts, updates, deletes and owner isolation. */
  private async handleTable(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.replace('/rest/v1/', '');
    if (
      this.isHistoryUnavailable &&
      (table === 'document_versions' ||
        table === 'deleted_documents' ||
        table === 'deleted_folders')
    ) {
      return json(route, 404, {
        code: 'PGRST205',
        message: `Could not find the table 'public.${table}' in the schema cache`,
      });
    }
    const owner = this.signedIn(request)?.id;
    const { rows, ownerColumn } = this.open(table);
    const isMine = (row: Row) => row[ownerColumn] === owner;

    let result = rows.filter((row) => isMine(row) && matchesFilters(row, url.searchParams));
    const orderParam = url.searchParams.get('order');
    if (orderParam) result = sortRows(result, orderParam);
    const now = this.nextTime();
    if (request.method() === 'POST') {
      const isUpsert = request.headers().prefer?.includes('merge-duplicates');
      if (isUpsert) for (const row of result) rows.splice(rows.indexOf(row), 1);
      const raw = request.postDataJSON() as Row | Row[];
      const incoming = Array.isArray(raw) ? raw : [raw];
      const isForeign = incoming.some((row) => (row[ownerColumn] ?? owner) !== owner);
      if (isForeign) return json(route, 403, { code: '42501' });
      const times = {
        created_at: now,
        updated_at: now,
        answered_at: now,
        joined_at: now,
        saved_at: now,
        deleted_at: now,
      };
      const inserted: Row[] = [];
      for (const item of incoming) {
        if (
          table === 'document_versions' &&
          rows.some(
            (existing) =>
              existing.owner_id === owner &&
              existing.document_id === item.document_id &&
              existing.scene_hash === item.scene_hash,
          )
        ) {
          return json(route, 409, { code: '23505', message: 'duplicate key value' });
        }
        const row: Row = {
          id: randomUUID(),
          ...times,
          ...item,
          scene_asset_ids: extractSceneAssetIds(item),
          [ownerColumn]: owner,
        };
        rows.push(row);
        inserted.push(row);
      }
      result = inserted;
    }
    if (request.method() === 'DELETE') {
      for (const row of result) rows.splice(rows.indexOf(row), 1);
    }
    if (request.method() === 'PATCH') {
      const patch = request.postDataJSON() as Row;
      for (const row of result) {
        Object.assign(row, patch, { updated_at: now });
        if ('content' in patch) row.scene_asset_ids = extractSceneAssetIds(row);
      }
    }
    const wantsOne = request.headers().accept?.includes('vnd.pgrst.object');
    await json(route, 200, wantsOne ? (result[0] ?? null) : result);
  }

  private async handleStorage(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/storage/v1/', '');
    if (path === 'object/list/assets' && request.method() === 'POST') {
      return json(route, 200, []);
    }
    if (path === 'object/assets' && request.method() === 'DELETE') {
      const body = (request.postDataJSON() ?? {}) as { prefixes?: string[] };
      for (const prefix of body.prefixes ?? []) this.files.delete(prefix);
      return json(route, 200, []);
    }
    if (path.startsWith('object/assets/')) {
      const key = path.slice('object/assets/'.length);
      if (request.method() === 'POST' || request.method() === 'PUT') {
        const body = request.postDataBuffer() ?? Buffer.alloc(0);
        const contentType = request.headers()['content-type'] ?? 'application/octet-stream';
        this.files.set(key, { body, contentType });
        return json(route, 200, { Key: `assets/${key}` });
      }
      if (request.method() === 'GET') {
        const file = this.files.get(key);
        if (!file) return json(route, 400, { statusCode: '404', message: 'Not found' });
        return route.fulfill({
          status: 200,
          headers: { ...HEADERS, 'content-type': file.contentType },
          body: file.body,
        });
      }
    }
    return json(route, 404, { statusCode: '404', message: 'Not found' });
  }
}

function sortRows(rows: Row[], orderParam: string): Row[] {
  const specs = orderParam.split(',').map((part) => {
    const [column = '', dir = 'asc'] = part.split('.');
    return { column, desc: dir === 'desc' };
  });
  return [...rows].sort((a, b) => {
    for (const { column, desc } of specs) {
      const av = String(a[column] ?? '');
      const bv = String(b[column] ?? '');
      if (av !== bv) return desc ? bv.localeCompare(av) : av.localeCompare(bv);
    }
    return 0;
  });
}

function matchesFilters(row: Row, params: URLSearchParams): boolean {
  for (const [key, value] of params.entries()) {
    if (key === 'select' || key === 'order' || key === 'offset' || key === 'limit') continue;
    const actual = row[key];
    if (value.startsWith('eq.')) {
      if (String(actual ?? '') !== value.slice(3)) return false;
    } else if (value.startsWith('in.(') && value.endsWith(')')) {
      const allowed = value.slice(4, -1).split(',');
      if (!allowed.includes(String(actual ?? ''))) return false;
    } else if (value.startsWith('lt.')) {
      if (!(typeof actual === 'string' && actual < value.slice(3))) return false;
    }
  }
  return true;
}

function extractSceneAssetIds(row: Row): string[] {
  const scene =
    (row.scene as { elements?: Record<string, { assetId?: string }> } | undefined) ??
    (row.content as { scene?: { elements?: Record<string, { assetId?: string }> } } | undefined)
      ?.scene;
  if (!scene?.elements) return [];
  return [
    ...new Set(
      Object.values(scene.elements).flatMap((element) =>
        typeof element?.assetId === 'string' ? [element.assetId] : [],
      ),
    ),
  ];
}

function toUser({ id, email, isConfirmed, providers }: Account): Row {
  return {
    id,
    email,
    aud: 'authenticated',
    app_metadata: { provider: providers[0], providers },
    user_metadata: {},
    email_confirmed_at: isConfirmed ? '2026-12-23T00:00:00Z' : null,
    created_at: '2026-12-23T00:00:00Z',
  };
}

function toSession(account: Account): Row {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
  return {
    // Nobody checks the signature here.
    access_token: `${encode({ alg: 'ES256' })}.${encode({ sub: account.id, exp: expiresAt })}.c2ln`,
    refresh_token: randomUUID(),
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: expiresAt,
    user: toUser(account),
  };
}

/** A redirect in a stubbed answer would not be followed. */
function sendTo(route: Route, address: URL): Promise<void> {
  const body = `<script>location.replace(${JSON.stringify(address.href)})</script>`;
  return route.fulfill({ contentType: 'text/html', body });
}

function json(route: Route, status: number, body: unknown): Promise<void> {
  return route.fulfill({ status, headers: HEADERS, json: body });
}

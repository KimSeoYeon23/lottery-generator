export interface StoredCookie {
  domain: string;
  subdomains: boolean;
  path: string;
  name: string;
  value: string;
}

export interface CookieJar {
  cookies: StoredCookie[];
}

export const createCookieJar = (): CookieJar => ({ cookies: [] });

const getDefaultPath = (pathname: string): string => {
  if (!pathname || !pathname.startsWith('/')) return '/';
  if (pathname === '/') return '/';
  const lastSlash = pathname.lastIndexOf('/');
  return lastSlash <= 0 ? '/' : pathname.slice(0, lastSlash);
};

const domainMatches = (hostname: string, cookie: StoredCookie): boolean => {
  const host = hostname.toLowerCase();
  const target = cookie.domain.toLowerCase();
  if (!cookie.subdomains) {
    return host === target;
  }
  return host === target || host.endsWith(`.${target}`);
};

const pathMatches = (pathname: string, cookiePath: string): boolean => {
  if (cookiePath === '/') return true;
  if (pathname === cookiePath) return true;
  const prefix = cookiePath.endsWith('/') ? cookiePath : `${cookiePath}/`;
  return pathname.startsWith(prefix);
};

const parseSetCookie = (header: string, requestUrl: URL): StoredCookie | null => {
  const parts = header.split(';').map((p) => p.trim());
  const first = parts[0];
  if (!first) return null;
  const eqIdx = first.indexOf('=');
  if (eqIdx <= 0) return null;

  const name = first.slice(0, eqIdx).trim();
  const value = first.slice(eqIdx + 1).trim();
  let domain = requestUrl.hostname.toLowerCase();
  let subdomains = false;
  let path = getDefaultPath(requestUrl.pathname);

  for (let i = 1; i < parts.length; i += 1) {
    const attr = parts[i];
    const attrEq = attr.indexOf('=');
    const attrName = (attrEq >= 0 ? attr.slice(0, attrEq) : attr).trim().toLowerCase();
    const attrVal = attrEq >= 0 ? attr.slice(attrEq + 1).trim() : '';

    if (attrName === 'domain' && attrVal) {
      domain = attrVal.replace(/^\.+/, '').toLowerCase();
      subdomains = true;
    } else if (attrName === 'path' && attrVal) {
      path = attrVal.startsWith('/') ? attrVal : '/';
    }
  }

  return { domain, subdomains, path, name, value };
};

export const storeResponseCookies = (jar: CookieJar, response: Response, url: string): void => {
  const parsedUrl = new URL(url);
  const headersObj = response.headers as Headers & { getSetCookie?: () => string[] };
  const setCookies = typeof headersObj.getSetCookie === 'function'
    ? headersObj.getSetCookie()
    : (response.headers.get('set-cookie') ? [response.headers.get('set-cookie') as string] : []);

  for (const raw of setCookies) {
    const parsed = parseSetCookie(raw, parsedUrl);
    if (!parsed) continue;
    const existingIdx = jar.cookies.findIndex(
      (c) =>
        c.name === parsed.name &&
        c.domain === parsed.domain &&
        c.path === parsed.path &&
        c.subdomains === parsed.subdomains,
    );
    if (existingIdx >= 0) {
      jar.cookies[existingIdx] = parsed;
    } else {
      jar.cookies.push(parsed);
    }
  }
};

export const buildCookieHeader = (jar: CookieJar, url: string): string => {
  const parsedUrl = new URL(url);
  const matched = jar.cookies.filter(
    (c) => domainMatches(parsedUrl.hostname, c) && pathMatches(parsedUrl.pathname, c.path),
  );
  // Deduplicate by name, preferring more specific path / latest entry
  const byName = new Map<string, string>();
  for (const c of matched) {
    if (c.value !== '') {
      byName.set(c.name, c.value);
    }
  }
  return Array.from(byName.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
};

export const getCookieValue = (jar: CookieJar, name: string): string => {
  for (let i = jar.cookies.length - 1; i >= 0; i -= 1) {
    if (jar.cookies[i].name === name && jar.cookies[i].value) {
      return jar.cookies[i].value;
    }
  }
  return '';
};

export const getPensionKey = (jar: CookieJar): string => {
  const dh = getCookieValue(jar, 'DHJSESSIONID');
  if (dh) return dh.slice(0, 32);
  const js = getCookieValue(jar, 'JSESSIONID');
  return js.slice(0, 32);
};

export interface FetchWithCookiesResult {
  response: Response;
  finalUrl: string;
}

export const fetchWithCookies = async (
  jar: CookieJar,
  url: string,
  init: RequestInit = {},
  options: { followRedirects?: boolean; maxRedirects?: number } = {},
): Promise<FetchWithCookiesResult> => {
  const followRedirects = options.followRedirects ?? true;
  const maxRedirects = options.maxRedirects ?? 10;

  let currentUrl = url;
  let currentMethod = (init.method ?? 'GET').toUpperCase();
  let currentBody = init.body;
  const baseHeaders = new Headers(init.headers ?? {});

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const reqHeaders = new Headers(baseHeaders);
    const cookieHeader = buildCookieHeader(jar, currentUrl);
    if (cookieHeader) {
      reqHeaders.set('Cookie', cookieHeader);
    }

    const response = await fetch(currentUrl, {
      ...init,
      method: currentMethod,
      body: currentBody,
      headers: reqHeaders,
      redirect: 'manual',
    });

    storeResponseCookies(jar, response, currentUrl);

    const status = response.status;
    const isRedirect = status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
    if (!followRedirects || !isRedirect) {
      return { response, finalUrl: currentUrl };
    }

    const location = response.headers.get('location');
    if (!location) {
      return { response, finalUrl: currentUrl };
    }

    currentUrl = new URL(location, currentUrl).toString();
    if (status === 301 || status === 302 || status === 303) {
      currentMethod = 'GET';
      currentBody = undefined;
      baseHeaders.delete('Content-Type');
      baseHeaders.delete('content-type');
    }
  }

  throw new Error(`Too many redirects while fetching ${url}`);
};

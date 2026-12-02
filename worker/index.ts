import {
  createDhlotteryClient,
  getFallbackPensionRound,
  getNextLottoDrawInfo,
} from './client';
import { generateNumbers, getStats } from './generator';

export interface Env {
  ASSETS: Fetcher;
}

const jsonResponse = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

const parseJsonBody = async (request: Request): Promise<Record<string, unknown>> => {
  const text = await request.text();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
};

const getCredentials = (body: Record<string, unknown>): { username: string; password: string } | null => {
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username || !password) return null;
  return { username, password };
};

const handleApi = async (request: Request, pathname: string): Promise<Response> => {
  if (pathname === '/api/stats') {
    return jsonResponse(getStats());
  }

  if (pathname === '/api/generate') {
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'POST only' }, 405);
    }
    const body = await parseJsonBody(request);
    const lottoCount = typeof body.lotto_count === 'number' ? body.lotto_count : 5;
    const pensionCount = typeof body.pension_count === 'number' ? body.pension_count : 5;
    return jsonResponse(generateNumbers(lottoCount, pensionCount));
  }

  if (pathname === '/api/balance') {
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'POST only' }, 405);
    }
    const body = await parseJsonBody(request);
    const creds = getCredentials(body);
    if (!creds) {
      return jsonResponse({ error: '아이디와 비밀번호를 입력하세요.' }, 401);
    }
    try {
      const client = await createDhlotteryClient(creds.username, creds.password);
      const result = await client.getBalance();
      return jsonResponse(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return jsonResponse({ error: msg }, 400);
    }
  }

  if (pathname === '/api/buy') {
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'POST only' }, 405);
    }
    const body = await parseJsonBody(request);
    const tickets = Array.isArray(body.tickets) ? (body.tickets as number[][]) : [];
    const mock = Boolean(body.mock);

    if (tickets.length === 0) {
      return jsonResponse({ error: '번호를 선택하세요.' }, 400);
    }

    if (mock) {
      const { round, drawDateDash } = getNextLottoDrawInfo();
      const bought = tickets.slice(0, 5).map((t, i) => ({
        slot: 'ABCDE'[i],
        mode: '수동',
        numbers: t.map((n) => String(n)),
      }));
      return jsonResponse({
        round,
        draw_date: drawDateDash,
        tickets: bought,
        mock: true,
      });
    }

    const creds = getCredentials(body);
    if (!creds) {
      return jsonResponse({ error: '아이디와 비밀번호를 입력하세요.' }, 401);
    }

    try {
      const client = await createDhlotteryClient(creds.username, creds.password);
      const result = await client.buyLotto(tickets);
      return jsonResponse(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return jsonResponse({ error: msg }, 400);
    }
  }

  if (pathname === '/api/buy-pension') {
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'POST only' }, 405);
    }
    const body = await parseJsonBody(request);
    let groups = Array.isArray(body.groups) ? (body.groups as number[]) : [];
    if (groups.length === 0 && typeof body.group === 'number') {
      groups = [body.group];
    }
    const mock = Boolean(body.mock);

    if (groups.length === 0) {
      return jsonResponse({ error: '조(group)를 선택하세요.' }, 400);
    }

    if (mock) {
      const rnd = getFallbackPensionRound();
      const results = groups.map((g) => ({
        round: rnd,
        group: g,
        numbers: [],
        mock: true,
      }));
      return jsonResponse({ results });
    }

    const creds = getCredentials(body);
    if (!creds) {
      return jsonResponse({ error: '아이디와 비밀번호를 입력하세요.' }, 401);
    }

    try {
      const client = await createDhlotteryClient(creds.username, creds.password);
      const results = [];
      for (const g of groups) {
        results.push(await client.buyPension(g));
      }
      return jsonResponse({ results });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return jsonResponse({ error: msg }, 400);
    }
  }

  if (pathname === '/api/pension-test') {
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'POST only' }, 405);
    }
    const body = await parseJsonBody(request);
    const creds = getCredentials(body);
    if (!creds) {
      return jsonResponse({ error: '아이디와 비밀번호를 입력하세요.' }, 401);
    }
    try {
      const client = await createDhlotteryClient(creds.username, creds.password);
      const result = await client.testPensionFormat();
      return jsonResponse(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return jsonResponse({ error: msg }, 400);
    }
  }

  if (pathname === '/api/save-credentials') {
    return jsonResponse(
      {
        error:
          '보안상 서버 계정 저장은 지원하지 않습니다. 구매/조회 시 아이디와 비밀번호를 직접 입력해 주세요.',
      },
      410,
    );
  }

  return jsonResponse({ error: 'Not Found' }, 404);
};

export default {
  fetch: async (request: Request, env: Env): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, url.pathname);
    }
    return env.ASSETS.fetch(request);
  },
};

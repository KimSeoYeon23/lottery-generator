import {
  createCookieJar,
  fetchWithCookies,
  getPensionKey,
  type CookieJar,
} from './cookie-jar';
import { aesDecrypt, aesEncrypt, rsaEncryptHex } from './crypto';

const BASE = 'https://www.dhlottery.co.kr';
const OL = 'https://ol.dhlottery.co.kr';
const EL = 'https://el.dhlottery.co.kr';

const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ko-KR,ko;q=0.9',
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const mod = (n: number, m: number): number => ((n % m) + m) % m;

export const getKstTodayUtcMs = (nowMs = Date.now()): number => {
  const kst = new Date(nowMs + 9 * 3600 * 1000);
  return Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
};

const pyWeekdayFromUtcMs = (utcMs: number): number =>
  mod(new Date(utcMs).getUTCDay() + 6, 7);

const formatDate = (utcMs: number, sep: '-' | '/'): string => {
  const d = new Date(utcMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${sep}${m}${sep}${day}`;
};

export const getNextLottoDrawInfo = (nowMs = Date.now()) => {
  const todayMs = getKstTodayUtcMs(nowMs);
  const weekday = pyWeekdayFromUtcMs(todayMs); // Mon=0 ... Sat=5 ... Sun=6
  const daysUntilSat = mod(5 - weekday, 7);
  const drawMs = todayMs + daysUntilSat * 86400000;
  const limitMs = drawMs + 365 * 86400000;
  const firstMs = Date.UTC(2002, 11, 7);
  const round = 1 + Math.floor((drawMs - firstMs) / (7 * 86400000));
  return {
    round,
    drawDateDash: formatDate(drawMs, '-'),
    drawDateSlash: formatDate(drawMs, '/'),
    limitDateSlash: formatDate(limitMs, '/'),
  };
};

export const getFallbackPensionRound = (nowMs = Date.now()): number => {
  const todayMs = getKstTodayUtcMs(nowMs);
  const weekday = pyWeekdayFromUtcMs(todayMs); // Thu=3
  const daysUntilThu = mod(3 - weekday, 7);
  const nextThuMs = todayMs + daysUntilThu * 86400000;
  const baseMs = Date.UTC(2024, 11, 26);
  return 244 + Math.floor((nextThuMs - baseMs) / (7 * 86400000)) - 1;
};

export interface BalanceResult {
  total: number;
  available: number;
  reserved: number;
  tickets: number;
}

export interface LottoBuyResult {
  round: number;
  draw_date: string;
  tickets: Array<{
    slot: string;
    mode: string;
    numbers: string[];
  }>;
}

export interface PensionBuyResult {
  round: number;
  group: number | string | null;
  numbers: number[];
  mock?: boolean;
}

export const createDhlotteryClient = async (username: string, password: string) => {
  const jar: CookieJar = createCookieJar();
  let pensionSessionReady = false;

  const get = (url: string, headers: Record<string, string> = {}) =>
    fetchWithCookies(jar, url, {
      method: 'GET',
      headers: { ...DEFAULT_HEADERS, ...headers },
    });

  const postForm = (
    url: string,
    body: string,
    headers: Record<string, string> = {},
    followRedirects = true,
  ) =>
    fetchWithCookies(
      jar,
      url,
      {
        method: 'POST',
        headers: {
          ...DEFAULT_HEADERS,
          'Content-Type': 'application/x-www-form-urlencoded',
          ...headers,
        },
        body,
      },
      { followRedirects },
    );

  // 로그인 수행
  const home = await get(`${BASE}/`);
  if (home.finalUrl.includes('index_check.html')) {
    throw new Error('동행복권 시스템 점검 중');
  }

  await get(`${BASE}/login`);

  const rsaRes = await get(`${BASE}/login/selectRsaModulus.do`, {
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    Referer: `${BASE}/login`,
  });
  const rsaJson = (await rsaRes.response.json()) as {
    data?: { rsaModulus?: string; publicExponent?: string };
  };
  if (!rsaJson.data?.rsaModulus || !rsaJson.data?.publicExponent) {
    throw new Error('RSA 키 획득 실패');
  }

  const modHex = rsaJson.data.rsaModulus;
  const expHex = rsaJson.data.publicExponent;
  const loginBody = new URLSearchParams({
    userId: rsaEncryptHex(username, modHex, expHex),
    userPswdEncn: rsaEncryptHex(password, modHex, expHex),
    inpUserId: username,
  }).toString();

  const loginRes = await postForm(`${BASE}/login/securityLoginCheck.do`, loginBody, {
    Origin: BASE,
    Referer: `${BASE}/login`,
  });

  if (loginRes.response.status !== 200 || !loginRes.finalUrl.includes('loginSuccess')) {
    throw new Error('로그인 실패 — 아이디/비밀번호 확인');
  }

  await get(`${BASE}/main`);
  await get(`${OL}/olotto/game/game645.do`);

  const getBalance = async (): Promise<BalanceResult> => {
    const res = await get(`${BASE}/mypage/selectUserMndp.do`, {
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: `${BASE}/mypage/home`,
    });
    const json = (await res.response.json()) as {
      data?: { userMndp?: Record<string, number | null> };
    };
    const data = json.data?.userMndp ?? {};
    const total =
      ((data.pntDpstAmt ?? 0) - (data.pntTkmnyAmt ?? 0)) +
      ((data.ncsblDpstAmt ?? 0) - (data.ncsblTkmnyAmt ?? 0)) +
      ((data.csblDpstAmt ?? 0) - (data.csblTkmnyAmt ?? 0));
    const available = data.crntEntrsAmt ?? 0;
    const reserved = data.rsvtOrdrAmt ?? 0;
    return {
      total,
      available,
      reserved,
      tickets: Math.floor(available / 1000),
    };
  };

  const buyLotto = async (tickets: number[][]): Promise<LottoBuyResult> => {
    const sliced = tickets.slice(0, 5);
    const readyRes = await fetchWithCookies(jar, `${OL}/olotto/game/egovUserReadySocket.json`, {
      method: 'POST',
      headers: DEFAULT_HEADERS,
    });
    const readyJson = (await readyRes.response.json()) as { ready_ip: string };
    const direct = readyJson.ready_ip;

    const { round, drawDateDash, drawDateSlash, limitDateSlash } = getNextLottoDrawInfo();

    const param = sliced.map((nums, i) => {
      const slot = 'ABCDE'[i];
      const sorted = [...nums].sort((a, b) => a - b).join(',');
      if (nums && nums.length === 6) {
        return { genType: '1', arrGameChoiceNum: sorted, alpabet: slot };
      }
      if (nums && nums.length >= 1 && nums.length <= 5) {
        return { genType: '2', arrGameChoiceNum: sorted, alpabet: slot };
      }
      return { genType: '0', arrGameChoiceNum: null, alpabet: slot };
    });

    const buyBody = new URLSearchParams({
      round: String(round),
      direct,
      nBuyAmount: String(1000 * sliced.length),
      param: JSON.stringify(param),
      ROUND_DRAW_DATE: drawDateSlash,
      WAMT_PAY_TLMT_END_DT: limitDateSlash,
      gameCnt: String(sliced.length),
      saleMdaDcd: '10',
    }).toString();

    const buyRes = await postForm(`${OL}/olotto/game/execBuy.do`, buyBody, {
      Referer: `${OL}/olotto/game/game645.do`,
      Origin: OL,
    });
    const result = JSON.parse(await buyRes.response.text()) as {
      result?: {
        resultCode?: string;
        resultMsg?: string;
        arrGameChoiceNum?: string[];
      };
    };

    if (result.result?.resultCode !== '100') {
      const msg = result.result?.resultMsg ?? '알 수 없는 오류';
      throw new Error(`구매 실패: ${msg}`);
    }

    const modeMap: Record<string, string> = { '1': '수동', '2': '반자동', '3': '자동' };
    const bought = (result.result.arrGameChoiceNum ?? []).map((line) => ({
      slot: line[0],
      mode: modeMap[line[line.length - 1]] ?? '?',
      numbers: line.slice(2, -1).split('|'),
    }));

    return {
      round,
      draw_date: drawDateDash,
      tickets: bought,
    };
  };

  const initPensionSession = async (): Promise<void> => {
    await get(`${BASE}/gameInfo/win720Login.do`);
    await get(`${EL}/game/pension720/game.jsp`);
  };

  const getPensionRound = async (): Promise<string> => {
    try {
      const res = await get(`${BASE}/common.do?method=main`);
      const html = await res.response.text();
      const match = html.match(/<strong[^>]*\bid=["']drwNo720["'][^>]*>\s*(\d+)\s*<\/strong>/i);
      if (match?.[1]) {
        return String(Number(match[1]) - 1);
      }
    } catch {
      // fallback below
    }
    return String(getFallbackPensionRound());
  };

  const pensionHeaders = (): Record<string, string> => ({
    Origin: EL,
    Referer: `${EL}/game/pension720/game.jsp`,
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'X-Requested-With': 'XMLHttpRequest',
  });

  const postEnc = async (url: string, payload: string): Promise<Record<string, unknown>> => {
    const key = getPensionKey(jar);
    const encrypted = await aesEncrypt(payload, key);
    const body = `q=${encodeURIComponent(encrypted)}`;
    const res = await postForm(url, body, pensionHeaders());
    const text = await res.response.text();
    const endpoint = url.split('/').pop() ?? url;

    let outer: { q?: string };
    try {
      outer = JSON.parse(text) as { q?: string };
    } catch {
      throw new Error(`서버 응답 파싱 실패 (${endpoint}): ${text.slice(0, 200)}`);
    }
    if (!outer.q) {
      throw new Error(`응답에 q 필드 없음 (${endpoint}): ${text.slice(0, 200)}`);
    }
    const decrypted = await aesDecrypt(outer.q, key);
    return JSON.parse(decrypted) as Record<string, unknown>;
  };

  const buyPension = async (group: number | null, mock = false): Promise<PensionBuyResult> => {
    if (!pensionSessionReady) {
      await initPensionSession();
      pensionSessionReady = true;
    }
    const rnd = await getPensionRound();
    if (mock) {
      return { round: Number(rnd), group, numbers: [], mock: true };
    }

    const allGroups = group === null;
    const selClsNo = allGroups ? '' : String(group);

    // 1단계: makeAutoNo.do
    const autoPayload =
      `ROUND=${rnd}&round=${rnd}&LT_EPSD=${rnd}` +
      `&SEL_NO=&BUY_CNT=${allGroups ? '' : '1'}&AUTO_SEL_SET=SA` +
      `&SEL_CLASS=${selClsNo}&BUY_TYPE=A&ACCS_TYPE=01`;
    const autoRes = await postEnc(`${EL}/makeAutoNo.do`, autoPayload);
    if (String(autoRes.resultCode ?? '') !== '100') {
      throw new Error(`번호 생성 실패: ${JSON.stringify(autoRes)}`);
    }

    const actualLotNo = String(autoRes.selLotNo ?? '').split(',')[0].trim();
    const actualClsNo = allGroups ? '' : String(autoRes.sPReqClass ?? selClsNo);
    if (allGroups && !/^\d{6}$/.test(actualLotNo)) {
      throw new Error(`모든조 번호 형식 오류: ${JSON.stringify(autoRes)}`);
    }

    // 2단계: 주문번호 발급
    await sleep(500);
    const orderPayload =
      `ROUND=${rnd}&round=${rnd}&LT_EPSD=${rnd}` +
      `&AUTO_SEL_SET=SA&SEL_CLASS=${actualClsNo}&SEL_NO=${actualLotNo}` +
      `&BUY_TYPE=${allGroups ? 'M' : 'A'}&BUY_CNT=${allGroups ? 5 : 1}`;
    const orderRes = await postEnc(`${EL}/makeOrderNo.do`, orderPayload);
    const orderNo = String(orderRes.orderNo ?? '');
    const orderDate = String(orderRes.orderDate ?? '');
    const orderDebug = JSON.stringify(orderRes);
    if (!orderNo) {
      throw new Error(`주문번호 발급 실패: ${orderDebug}`);
    }

    // 3단계: 실제 구매
    await sleep(300);
    let buyNo: string;
    let cnt: number;
    let setType: string;
    let buyType: string;
    let buytype: string;
    let classnum: string;
    let selnum: string;

    if (allGroups) {
      buyNo = [1, 2, 3, 4, 5].map((g) => `${g}${actualLotNo}`).join('%2C');
      cnt = 5;
      setType = 'SA';
      buyType = 'A';
      buytype = 'M';
      classnum = '';
      selnum = '';
    } else {
      buyNo = `1${actualClsNo}${actualLotNo}`;
      cnt = 1;
      setType = 'A';
      buyType = 'A';
      buytype = 'A';
      classnum = actualClsNo;
      selnum = actualLotNo;
    }

    const connPayload =
      `ROUND=${rnd}&FLAG=&BUY_KIND=01&BUY_NO=${buyNo}&BUY_CNT=${cnt}` +
      `&BUY_SET_TYPE=${Array(cnt).fill(setType).join('%2C')}&BUY_TYPE=${Array(cnt).fill(buyType).join('%2C')}&CS_TYPE=01` +
      `&orderNo=${encodeURIComponent(orderNo)}&orderDate=${encodeURIComponent(orderDate)}` +
      `&TRANSACTION_ID=&WIN_DATE=&USER_ID=${username}&PAY_TYPE=01` +
      `&resultErrorCode=&resultErrorMsg=&resultOrderNo=` +
      `&WORKING_FLAG=true&NUM_CHANGE_TYPE=&auto_process=N` +
      `&set_type=${setType}&classnum=${classnum}&selnum=${selnum}&buytype=${buytype}` +
      `&num1=&num2=&num3=&num4=&num5=&num6=` +
      `&DSEC=0&CLOSE_DATE=&verifyYN=N&curdeposit=&curpay=${1000 * cnt}` +
      `&DROUND=${rnd}&lotto720_radio_group=on`;

    const connEncrypted = await aesEncrypt(connPayload, getPensionKey(jar));
    const connRes = await postForm(
      `${EL}/connPro.do`,
      `q=${encodeURIComponent(connEncrypted)}`,
      pensionHeaders(),
      false,
    );
    const connText = await connRes.response.text();
    if (!connText.trim().startsWith('{')) {
      throw new Error(
        `connPro HTML 응답 (orderNo=${orderNo}, orderDate=${orderDate}, buy_no=${buyNo}): ${connText.slice(0, 200)}`,
      );
    }

    const outer = JSON.parse(connText) as { q?: string } & Record<string, unknown>;
    const result = outer.q
      ? (JSON.parse(await aesDecrypt(outer.q, getPensionKey(jar))) as Record<string, unknown>)
      : outer;

    const resultInner = (result.result as Record<string, unknown> | undefined) ?? result;
    const resultMsg = String(resultInner.resultMsg ?? '').toUpperCase();
    const resultCode = String(resultInner.resultCode ?? '');
    if (resultMsg !== 'SUCCESS' && resultCode !== '100') {
      throw new Error(`구매 실패: ${JSON.stringify(result)} | makeOrderNo: ${orderDebug}`);
    }

    return {
      round: Number(rnd),
      group: allGroups ? '모든조' : Number(actualClsNo),
      numbers: actualLotNo.split('').map(Number),
    };
  };

  const testPensionFormat = async (): Promise<{
    round: string;
    key_attempts: Record<string, string>;
  }> => {
    await initPensionSession();
    const rnd = await getPensionRound();
    const payload =
      `ROUND=${rnd}&round=${rnd}&LT_EPSD=${rnd}` +
      `&SEL_NO=&BUY_CNT=&AUTO_SEL_SET=SA&SEL_CLASS=&BUY_TYPE=A&ACCS_TYPE=01`;
    const encrypted = await aesEncrypt(payload, getPensionKey(jar));
    const res = await postForm(
      `${EL}/makeAutoNo.do`,
      `q=${encodeURIComponent(encrypted)}`,
      pensionHeaders(),
    );
    const outer = (await res.response.json()) as { q?: string };
    const rawQ = outer.q ?? '';

    const keyAttempts: Record<string, string> = {};
    for (const c of jar.cookies) {
      if (c.name === 'JSESSIONID' || c.name === 'DHJSESSIONID') {
        const label = `${c.domain}::${c.name}`;
        try {
          keyAttempts[label] = await aesDecrypt(rawQ, c.value.slice(0, 32));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          keyAttempts[label] = `실패: ${msg}`;
        }
      }
    }

    return {
      round: rnd,
      key_attempts: keyAttempts,
    };
  };

  return {
    getBalance,
    buyLotto,
    buyPension,
    testPensionFormat,
  };
};

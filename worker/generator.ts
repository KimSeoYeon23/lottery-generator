import rawStats from '../backend/stats.json';

type NumMap = Record<number, number>;

interface RawStatsJson {
  lotto_freq?: Record<string, number>;
  lotto_recent_50?: Record<string, number>;
  lotto_sum_range?: number[];
  pension_group_freq?: Record<string, number>;
  pension_digit_freq?: Array<Record<string, number>>;
}

export interface LottoResult {
  strategy: string;
  numbers: number[];
  sum: number;
  odd_even: string;
}

export interface PensionResult {
  strategy: string;
  group: number;
  numbers: number[];
}

export interface StatsResponse {
  lotto: {
    top10: Array<{ number: number; count: number }>;
    bottom5: Array<{ number: number; count: number }>;
    hot5: Array<{ number: number; count: number }>;
    cold5: Array<{ number: number; count: number }>;
    sum_range: [number, number];
  };
  pension: {
    group_freq: Array<{ group: number; count: number }>;
    digit_stats: Array<{
      position: string;
      top3: Array<{ digit: number; count: number }>;
    }>;
  };
}

// 역대 통계 데이터 (하드코딩 폴백)
const LOTTO_FREQ: NumMap = {
  1: 157, 2: 145, 3: 157, 4: 154, 5: 144, 6: 154, 7: 150, 8: 145, 9: 125,
  10: 151, 11: 147, 12: 168, 13: 168, 14: 166, 15: 155, 16: 147, 17: 165,
  18: 169, 19: 152, 20: 164, 21: 156, 22: 140, 23: 135, 24: 158, 25: 142,
  26: 156, 27: 165, 28: 151, 29: 143, 30: 145, 31: 155, 32: 143, 33: 166,
  34: 178, 35: 147, 36: 154, 37: 155, 38: 160, 39: 148, 40: 162, 41: 142,
  42: 150, 43: 164, 44: 160, 45: 168,
};

const LOTTO_RECENT_50: NumMap = {
  1: 8, 2: 5, 3: 9, 4: 7, 5: 6, 6: 8, 7: 5, 8: 7, 9: 7,
  10: 6, 11: 4, 12: 5, 13: 7, 14: 3, 15: 10, 16: 11, 17: 7, 18: 6,
  19: 8, 20: 6, 21: 4, 22: 5, 23: 8, 24: 7, 25: 7, 26: 7, 27: 13,
  28: 11, 29: 6, 30: 6, 31: 8, 32: 6, 33: 7, 34: 2, 35: 5, 36: 7,
  37: 7, 38: 7, 39: 6, 40: 7, 41: 8, 42: 4, 43: 4, 44: 6, 45: 7,
};

const LOTTO_SUM_RANGE: [number, number] = [94, 166];

const PENSION_GROUP_FREQ: NumMap = { 1: 65, 2: 49, 3: 58, 4: 67, 5: 57 };

const PENSION_DIGIT_FREQ: NumMap[] = [
  { 4: 37, 8: 36, 1: 33, 5: 32, 9: 31, 0: 24, 3: 23, 2: 22, 7: 21, 6: 19 },
  { 4: 40, 3: 37, 7: 34, 1: 32, 0: 31, 5: 26, 9: 24, 6: 22, 8: 18, 2: 15 },
  { 9: 34, 7: 33, 6: 32, 2: 31, 5: 30, 8: 26, 0: 25, 1: 22, 3: 22, 4: 19 },
  { 2: 35, 3: 35, 0: 34, 1: 32, 5: 31, 4: 27, 7: 25, 9: 24, 6: 22, 8: 19 },
  { 6: 33, 8: 31, 7: 30, 3: 27, 0: 26, 2: 25, 5: 23, 9: 21, 1: 20, 4: 18 },
  { 6: 33, 8: 31, 7: 30, 3: 27, 0: 26, 2: 25, 5: 23, 9: 21, 1: 20, 4: 18 },
];

const toNumMap = (obj?: Record<string, number>): NumMap | null => {
  if (!obj) return null;
  const out: NumMap = {};
  for (const [k, v] of Object.entries(obj)) {
    out[Number(k)] = v;
  }
  return out;
};

const loadLiveLottoStats = (): {
  freq: NumMap;
  recent: NumMap;
  sumRange: [number, number];
} => {
  const data = rawStats as RawStatsJson;
  const freq = toNumMap(data.lotto_freq);
  const recent = toNumMap(data.lotto_recent_50);
  const sum = data.lotto_sum_range;
  if (freq && recent && Array.isArray(sum) && sum.length === 2) {
    return {
      freq,
      recent,
      sumRange: [Number(sum[0]), Number(sum[1])],
    };
  }
  return {
    freq: LOTTO_FREQ,
    recent: LOTTO_RECENT_50,
    sumRange: LOTTO_SUM_RANGE,
  };
};

const loadLivePensionStats = (): {
  groupFreq: NumMap;
  digitFreq: NumMap[];
} => {
  const data = rawStats as RawStatsJson;
  const gf = toNumMap(data.pension_group_freq);
  const df = data.pension_digit_freq;
  if (gf && Array.isArray(df) && df.length === 6) {
    const parsedDigits = df.map((item) => toNumMap(item) ?? {});
    return { groupFreq: gf, digitFreq: parsedDigits };
  }
  return {
    groupFreq: PENSION_GROUP_FREQ,
    digitFreq: PENSION_DIGIT_FREQ,
  };
};

const randInt = (min: number, max: number): number =>
  Math.floor(Math.random() * (max - min + 1)) + min;

const weightedPickOne = <T>(items: T[], weights: number[]): T => {
  let total = 0;
  for (const w of weights) total += Math.max(0, w);
  if (total <= 0) {
    return items[randInt(0, items.length - 1)];
  }
  let target = Math.random() * total;
  for (let i = 0; i < items.length; i += 1) {
    target -= Math.max(0, weights[i]);
    if (target <= 0) return items[i];
  }
  return items[items.length - 1];
};

const sampleWithoutReplacement = <T>(items: T[], count: number): T[] => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.slice(0, count);
};

const sortAsc = (nums: number[]): number[] => [...nums].sort((a, b) => a - b);

const LOTTO_POOL = Array.from({ length: 45 }, (_, i) => i + 1);

const weightedPickUnique = (
  weights: NumMap,
  count: number,
  exclude?: Set<number>,
): number[] => {
  const pool = exclude
    ? LOTTO_POOL.filter((n) => !exclude.has(n))
    : LOTTO_POOL;
  const w = pool.map((n) => weights[n] ?? 1);
  const chosen = new Set<number>();
  for (let i = 0; i < 2000 && chosen.size < count; i += 1) {
    chosen.add(weightedPickOne(pool, w));
  }
  return sortAsc(Array.from(chosen));
};

const validateLotto = (nums: number[], sumRange: [number, number]): boolean => {
  const sum = nums.reduce((acc, n) => acc + n, 0);
  if (sum < sumRange[0] || sum > sumRange[1]) return false;
  const odds = nums.filter((n) => n % 2 === 1).length;
  return odds >= 1 && odds <= 5;
};

const createLottoGenerator = () => {
  const { freq, recent, sumRange } = loadLiveLottoStats();

  const strategyFrequency = (): number[] => {
    for (let i = 0; i < 200; i += 1) {
      const nums = weightedPickUnique(freq, 6);
      if (validateLotto(nums, sumRange)) return nums;
    }
    return weightedPickUnique(freq, 6);
  };

  const strategyHotCold = (): number[] => {
    const hot = Object.keys(recent)
      .map(Number)
      .sort((a, b) => (recent[b] ?? 0) - (recent[a] ?? 0))
      .slice(0, 15);
    const cold = Object.keys(recent)
      .map(Number)
      .sort((a, b) => (recent[a] ?? 0) - (recent[b] ?? 0))
      .slice(0, 10);

    for (let i = 0; i < 200; i += 1) {
      const combined = Array.from(
        new Set([
          ...sampleWithoutReplacement(hot, 4),
          ...sampleWithoutReplacement(cold, 2),
        ]),
      );
      const nums = sortAsc(combined);
      if (nums.length === 6 && validateLotto(nums, sumRange)) return nums;
    }
    return sortAsc([
      ...sampleWithoutReplacement(hot.slice(0, 10), 4),
      ...sampleWithoutReplacement(cold.slice(0, 5), 2),
    ]);
  };

  const strategyBalanced = (): number[] => {
    const zones: Array<[number, number]> = [
      [1, 10],
      [11, 20],
      [21, 30],
      [31, 40],
      [41, 45],
    ];
    for (let i = 0; i < 500; i += 1) {
      const zoneCount = Math.random() < 0.5 ? 4 : 5;
      const chosenZones = sampleWithoutReplacement(zones, zoneCount);
      const nums: number[] = [];
      for (const [lo, hi] of chosenZones) {
        const zn = Array.from({ length: hi - lo + 1 }, (_, idx) => lo + idx);
        nums.push(weightedPickOne(zn, zn.map((n) => freq[n] ?? 1)));
      }
      const unique = new Set(nums);
      while (unique.size < 6) {
        const rem = LOTTO_POOL.filter((n) => !unique.has(n));
        unique.add(weightedPickOne(rem, rem.map((n) => freq[n] ?? 1)));
      }
      const candidate = sortAsc(Array.from(unique)).slice(0, 6);
      if (candidate.length === 6) {
        const odds = candidate.filter((n) => n % 2 === 1).length;
        if (odds >= 2 && odds <= 4 && validateLotto(candidate, sumRange)) {
          return candidate;
        }
      }
    }
    return strategyFrequency();
  };

  const strategyConsecutive = (): number[] => {
    for (let i = 0; i < 300; i += 1) {
      const base = randInt(1, 44);
      const pair = [base, base + 1];
      const rest = weightedPickUnique(freq, 4, new Set(pair));
      const nums = sortAsc(Array.from(new Set([...pair, ...rest])));
      if (nums.length === 6 && validateLotto(nums, sumRange)) return nums;
    }
    return strategyFrequency();
  };

  const strategyEnsemble = (): number[] => {
    const score = new Map<number, number>();
    const funcs = [
      strategyFrequency,
      strategyHotCold,
      strategyBalanced,
      strategyConsecutive,
    ];
    for (let i = 0; i < 50; i += 1) {
      for (const fn of funcs) {
        for (const n of fn()) {
          score.set(n, (score.get(n) ?? 0) + 1);
        }
      }
    }
    const top = Array.from(score.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 18)
      .map(([n]) => n);

    for (let i = 0; i < 200; i += 1) {
      const nums = sortAsc(sampleWithoutReplacement(top, 6));
      if (validateLotto(nums, sumRange)) return nums;
    }
    return sortAsc(sampleWithoutReplacement(top, 6));
  };

  const strategies: Array<[string, () => number[]]> = [
    ['빈도 가중', strategyFrequency],
    ['핫/콜드 조합', strategyHotCold],
    ['밸런스 최적화', strategyBalanced],
    ['연속번호 포함', strategyConsecutive],
    ['앙상블', strategyEnsemble],
  ];

  return {
    generate: (count = 5): LottoResult[] => {
      const results: LottoResult[] = [];
      for (let i = 0; i < count; i += 1) {
        const [name, fn] = strategies[i % strategies.length];
        const nums = fn();
        const odds = nums.filter((n) => n % 2 === 1).length;
        results.push({
          strategy: name,
          numbers: nums,
          sum: nums.reduce((acc, n) => acc + n, 0),
          odd_even: `${odds}:${6 - odds}`,
        });
      }
      return results;
    },
  };
};

const pickFromFreq = (freq: NumMap): number => {
  const keys = Object.keys(freq).map(Number);
  const weights = keys.map((k) => freq[k]);
  return weightedPickOne(keys, weights);
};

const topEntries = (freq: NumMap, limit: number): Array<[number, number]> =>
  Object.entries(freq)
    .map(([k, v]): [number, number] => [Number(k), v])
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);

const createPensionGenerator = () => {
  const { groupFreq, digitFreq } = loadLivePensionStats();

  const strategyFrequency = (): { group: number; numbers: number[] } => ({
    group: pickFromFreq(groupFreq),
    numbers: digitFreq.map((df) => pickFromFreq(df)),
  });

  const strategyTopHeavy = (): { group: number; numbers: number[] } => {
    const group = pickFromFreq(groupFreq);
    const numbers = digitFreq.map((df) => {
      const top3: NumMap = {};
      for (const [d, c] of topEntries(df, 3)) {
        top3[d] = c;
      }
      return pickFromFreq(top3);
    });
    return { group, numbers };
  };

  const strategySpread = (): { group: number; numbers: number[] } => {
    const group = pickFromFreq(groupFreq);
    const used = new Set<number>();
    const numbers: number[] = [];
    for (let p = 0; p < 6; p += 1) {
      const freq = { ...digitFreq[p] };
      for (const u of used) {
        if (u in freq) {
          freq[u] = Math.max(1, Math.floor(freq[u] / 3));
        }
      }
      const d = pickFromFreq(freq);
      numbers.push(d);
      used.add(d);
    }
    return { group, numbers };
  };

  const strategyUnderdog = (): { group: number; numbers: number[] } => {
    const maxG = Math.max(...Object.values(groupFreq));
    const invG: NumMap = {};
    for (const [k, v] of Object.entries(groupFreq)) {
      invG[Number(k)] = maxG - v + 10;
    }
    const group = pickFromFreq(invG);
    const numbers = digitFreq.map((df) => {
      const mx = Math.max(...Object.values(df));
      const inv: NumMap = {};
      for (const [k, v] of Object.entries(df)) {
        inv[Number(k)] = mx - v + 5;
      }
      return pickFromFreq(inv);
    });
    return { group, numbers };
  };

  const strategyEnsemble = (): { group: number; numbers: number[] } => {
    const gs = new Map<number, number>();
    const ds = Array.from({ length: 6 }, () => new Map<number, number>());
    const funcs = [
      strategyFrequency,
      strategyTopHeavy,
      strategySpread,
      strategyUnderdog,
    ];
    for (let i = 0; i < 100; i += 1) {
      for (const fn of funcs) {
        const r = fn();
        gs.set(r.group, (gs.get(r.group) ?? 0) + 1);
        r.numbers.forEach((d, p) => {
          ds[p].set(d, (ds[p].get(d) ?? 0) + 1);
        });
      }
    }
    const bestGroup = Array.from(gs.entries()).sort((a, b) => b[1] - a[1])[0][0];
    const bestDigits = ds.map(
      (map) => Array.from(map.entries()).sort((a, b) => b[1] - a[1])[0][0],
    );
    return { group: bestGroup, numbers: bestDigits };
  };

  const strategies: Array<[string, () => { group: number; numbers: number[] }]> = [
    ['빈도 가중', strategyFrequency],
    ['TOP3 집중', strategyTopHeavy],
    ['분산형', strategySpread],
    ['역발상', strategyUnderdog],
    ['앙상블', strategyEnsemble],
  ];

  return {
    generate: (count = 5): PensionResult[] => {
      const results: PensionResult[] = [];
      for (let i = 0; i < count; i += 1) {
        const [name, fn] = strategies[i % strategies.length];
        const r = fn();
        results.push({ strategy: name, ...r });
      }
      return results;
    },
  };
};

export const generateNumbers = (
  lottoCount = 5,
  pensionCount = 5,
): { lotto: LottoResult[]; pension: PensionResult[]; stats: StatsResponse } => ({
  lotto: createLottoGenerator().generate(lottoCount),
  pension: createPensionGenerator().generate(pensionCount),
  stats: getStats(),
});

export const getStats = (): StatsResponse => {
  const { freq, recent, sumRange } = loadLiveLottoStats();
  const { groupFreq, digitFreq } = loadLivePensionStats();

  const top10 = Object.entries(freq)
    .map(([k, v]) => ({ number: Number(k), count: v }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  const bottom5 = Object.entries(freq)
    .map(([k, v]) => ({ number: Number(k), count: v }))
    .sort((a, b) => a.count - b.count)
    .slice(0, 5);
  const hot5 = Object.entries(recent)
    .map(([k, v]) => ({ number: Number(k), count: v }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const cold5 = Object.entries(recent)
    .map(([k, v]) => ({ number: Number(k), count: v }))
    .sort((a, b) => a.count - b.count)
    .slice(0, 5);

  const posNames = ['십만', '만', '천', '백', '십', '일'];
  const digitStats = posNames.map((position, idx) => ({
    position,
    top3: topEntries(digitFreq[idx], 3).map(([digit, count]) => ({ digit, count })),
  }));

  const groupFreqList = Object.entries(groupFreq)
    .map(([k, v]) => ({ group: Number(k), count: v }))
    .sort((a, b) => a.group - b.group);

  return {
    lotto: {
      top10,
      bottom5,
      hot5,
      cold5,
      sum_range: sumRange,
    },
    pension: {
      group_freq: groupFreqList,
      digit_stats: digitStats,
    },
  };
};

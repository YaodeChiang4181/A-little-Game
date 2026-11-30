import { FlankTerrain, Terrain } from '../types';

/**
 * =========================================================================
 * 動態戰場環境註冊表 (Terrain Registry) - 專業像素無 Emoji 版
 * =========================================================================
 */

/** 左右路環境詞綴；倍率固定為 ×1，規則由共用引擎解讀 id。 */
export const FLANK_TERRAIN_POOL: FlankTerrain[] = [
  {
    id: 'muddy',
    name: '泥濘沼澤',
    badge: '等級反轉',
    description: '本路反轉基礎等級：1 等最強，依序為 2、3、4 等。反轉後等級用於計算本路分數。',
    color: '#2e7d32',
    icon: 'swamp',
    weight: 1
  },
  {
    id: 'resonance',
    name: '共鳴祭壇',
    badge: '連階共鳴',
    description: '若己方本回合三張出戰牌的基礎等級連續，本路戰力額外 +3。',
    color: '#8b5cf6',
    icon: 'resonance',
    weight: 1
  },
  {
    id: 'meat_grinder',
    name: '絞肉機',
    badge: '平手重創',
    description: '本路平手時，雙方各失去 1 點生命。',
    color: '#dc2626',
    icon: 'meat_grinder',
    weight: 1
  },
  {
    id: 'vanguard',
    name: '先鋒營地',
    badge: '低階先鋒',
    description: '本路打出 1 或 2 等卡牌時，該方本路戰力額外 +2。',
    color: '#16a34a',
    icon: 'vanguard',
    weight: 1
  },
  {
    id: 'fortress',
    name: '重裝堡壘',
    badge: '攻守代價',
    description: '本路打出 4 等卡牌時，獲勝額外增加 1 點淨勝分；落敗額外失去 1 點生命。',
    color: '#64748b',
    icon: 'fortress',
    weight: 1
  },
  {
    id: 'mirror',
    name: '鏡像迷宮',
    badge: '等級映照',
    description: '雙方本路基礎等級互相複製；若沒有其他加成，本路平手。',
    color: '#0288d1',
    icon: 'mirror_hall',
    weight: 1
  },
  {
    id: 'siphon',
    name: '能量虹吸',
    badge: '蓄力共振',
    description: '贏得本路的一方若本回合選擇 CHARGE，其方中路戰力額外 +1。',
    color: '#f59e0b',
    icon: 'siphon',
    weight: 1
  },
  {
    id: 'wasteland',
    name: '荒蕪之地',
    badge: '原始對決',
    description: '本路不附加任何效果，依卡牌有效戰力直接比較。',
    color: '#a16207',
    icon: 'wasteland',
    weight: 1
  }
];

const WASTELAND_TERRAIN = FLANK_TERRAIN_POOL.find(terrain => terrain.id === 'wasteland')!;

/** 開局抽取左右路環境；使用 Fisher–Yates 洗牌確保兩路不重複。 */
export function drawUniqueFlankTerrains(): [FlankTerrain, FlankTerrain] {
  const shuffled = [...FLANK_TERRAIN_POOL];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return [shuffled[0] ?? WASTELAND_TERRAIN, shuffled[1] ?? WASTELAND_TERRAIN];
}

/** Resolve a saved/networked terrain id; unknown ids safely use the neutral terrain. */
export function getFlankTerrain(id: string): FlankTerrain {
  return FLANK_TERRAIN_POOL.find(terrain => terrain.id === id) ?? WASTELAND_TERRAIN;
}

export const TERRAIN_POOL: Terrain[] = [
  // 1. 沼澤荒原 (Swamp)
  {
    id: 'swamp',
    name: '沼澤荒原',
    weight: 1,
    icon: 'swamp',
    color: '#2e7d32',
    description: '[ 泥沼阻滯 ] 雙方無法享有上一格傳遞的氣勢加成。',
    disableMomentum: true
  },

  // 2. 決鬥擂台 (Arena)
  {
    id: 'arena',
    name: '決鬥擂台',
    weight: 2,
    icon: 'arena',
    color: '#d32f2f',
    description: '[ 生死搏殺 ] 此格勝者帶給下一格的氣勢加成躍升為 +2。',
    onClashWin: (winner) => {
      if (winner !== 'tie') {
        return { bonusScore: 2, text: '[ 擂台 ARENA ] 勝者氣勢加乘 +2！' };
      }
      return {};
    }
  },

  // 3. 皇宮大殿 (Palace)
  {
    id: 'palace',
    name: '皇宮大殿',
    weight: 3,
    icon: 'palace',
    color: '#f57c00',
    description: '[ 王權加護 ] Lv.4 以上高階棋子在此格戰力額外 +1。'
  },

  // 4. 鏡像之殿 (Mirror Hall)
  {
    id: 'mirror_hall',
    name: '鏡像之殿',
    weight: 2,
    icon: 'mirror_hall',
    color: '#0288d1',
    description: '[ 偶數領域 ] 結算時此格產生的積分保底為偶數（奇數強制 +1）。',
    modifyScore: (score) => {
      return score % 2 !== 0 ? score + 1 : score;
    }
  },

  // 5. 靜默神殿 (Sanctuary)
  {
    id: 'sanctuary',
    name: '靜默神殿',
    weight: 1,
    icon: 'sanctuary',
    color: '#7b1fa2',
    description: '[ 異能封印 ] 聖光壓制，此格所有棋子被動特性失效。',
    isSilenceSanctuary: true
  },

  // 6. 雷霆斷崖 (Storm Cliff)
  {
    id: 'storm_cliff',
    name: '雷霆斷崖',
    weight: 3,
    icon: 'storm_cliff',
    color: '#fbc02d',
    description: '[ 狂雷轟鳴 ] 若此格戰鬥差值 ≥ 2，額外計入 +2 分。',
    modifyScore: (score, diff) => {
      return diff >= 2 ? score + 2 : score;
    }
  }
];

export const CLASSIC_TERRAINS: Terrain[] = [
  TERRAIN_POOL[0],
  {
    id: 'town',
    name: '城鎮街道',
    weight: 2,
    icon: 'town',
    color: '#8d6e63',
    description: '[ 街巷交鋒 ] 中堅平穩對決，乘數倍率固定為 x2。'
  },
  TERRAIN_POOL[2]
];

export function drawRandomTerrains(): Terrain[] {
  const shuffled = [...TERRAIN_POOL].sort(() => Math.random() - 0.5);
  const selected = shuffled.slice(0, 3);
  selected.sort((a, b) => a.weight - b.weight);
  return selected;
}

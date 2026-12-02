import { Card } from '../types';

/**
 * =========================================================================
 * 15 張標準三路博弈牌組 (15-Card Tactical Parity Deck)
 * 嚴格契合規格書：
 * - 牌組規模：15 張
 * - base_level: 1 ~ 4
 * - 特性角集中於 1~2 級；3~4 級為穩健高戰力白板
 * =========================================================================
 */

export const STANDARD_CARDS: Card[] = [
  // -----------------------------------------------------------------------
  // LV.1 梯隊 (共 4 張：2 特性角 + 2 純白板)
  // -----------------------------------------------------------------------
  {
    id: 'scout_rogue',
    name: '暗影盜賊',
    base_level: 1,
    level: 1,
    has_trait: true,
    avatar: { type: 'image', src: '/avatars/rogue.gif' },
    themeColor: '#10b981',
    lore: '游弋於戰場兩翼的盜賊，善於藉助側翼地形發動奇襲',
    trait: {
      id: 'scout_flank',
      name: '側翼突襲',
      badge: '突襲',
      trigger: 'ON_REVEAL',
      description: '若部署於左翼 (L0) 或右翼 (L2)，自身有效戰力 +1。',
      execute: (ctx) => {
        if (ctx.laneIndex === 0 || ctx.laneIndex === 2) {
          return {
            bonusEffectiveLevel: 1,
            popupText: '[ 突襲 FLANK ] 側翼借勢戰力 +1！'
          };
        }
        return null;
      }
    }
  },
  {
    id: 'Pink_Alien',
    name: '外星來客',
    base_level: 1,
    level: 1,
    has_trait: true,
    avatar: { type: 'image', src: '/avatars/Pink_Alien.gif' },
    themeColor: '#ad06a2ff',
    lore: '神秘的外星來客，似乎並不能用地球的語言與其溝通',
    isShopExclusive: true,
    trait: {
      id: 'trapper_snare',
      name: '牽制泥沼',
      badge: '牽制',
      trigger: 'ON_REVEAL',
      description: '開牌時，對位之敵方卡牌有效戰力 -1（最低為 0）。',
      execute: (ctx) => {
        const oppCard = ctx.oppCards[ctx.laneIndex];
        if (oppCard) {
          return {
            enemyEffectiveLevelModifier: -1,
            popupText: '[ 牽制 SNARE ] 削弱正對面敵軍 -1！'
          };
        }
        return null;
      }
    }
  },
  {
    id: 'Horse_Leon',
    name: '戰馬里昂',
    base_level: 1,
    level: 1,
    has_trait: true,
    avatar: { type: 'image', src: '/avatars/Horse.gif' },
    themeColor: '#ca3850ff',
    lore: '在為王國奔波大半個戰場後，主教為牠賜名里昂，至今仍可看到牠在草地馳騁的身影',
    trait: {
      id: 'nimble_stride',
      name: '身輕如燕',
      badge: '輕盈',
      trigger: 'ON_REVEAL',
      description: '於左右兩翼開牌時，若獲得任何戰場地形的正向戰力增益，額外再 +1 戰力。',
      execute: () => {
        // 場地增益結算主要在 engine.ts 判斷地形戰力變化後觸發
        return null;
      }
    }
  },
  {
    id: 'infantry_a',
    name: '先鋒步兵',
    base_level: 1,
    level: 1,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/Solider.gif' },
    themeColor: '#dc9f55ff',
    lore: '恪盡職守的常規陣線步兵，站在那裏似乎就很可靠。'
  },
  {
    id: 'pawn_infantry_c',
    name: '獨眼衛兵',
    base_level: 1,
    level: 1,
    has_trait: true,
    avatar: { type: 'image', src: '/avatars/Solider-a.gif' },
    themeColor: '#78909c',
    lore: '受過嚴格軍陣操練的獨眼衛兵，非常熱愛訓練，啞鈴彷彿已經成為生活的一部分',
    trait: {
      id: 'counter_strike',
      name: '逆境反擊',
      badge: '反擊',
      trigger: 'ON_REVEAL',
      description: '開牌時，若受到對位敵方負面特性影響，戰力反而 +1（抵銷負面並額外提升）。',
      execute: (ctx) => {
        const oppCard = ctx.oppCards[ctx.laneIndex];
        // 偵測對位敵軍是否擁有負面削弱特性（如牽制泥沼 trapper_snare）
        if (oppCard?.trait?.id === 'trapper_snare') {
          return {
            selfEffectiveLevelModifier: 2, // +1 抵銷原本的 -1，再 +1 達成「戰力反而加一」
            popupText: '[ 逆境反擊 ] 借力使力，戰力反增 +1！'
          };
        }
        return null;
      }
    }
  },

  // -----------------------------------------------------------------------
  // LV.2 梯隊 (共 4 張：2 特性角 + 2 純白板)
  // -----------------------------------------------------------------------
  {
    id: 'knight_guardian',
    name: '重裝鐵士',
    base_level: 2,
    level: 2,
    has_trait: true,
    avatar: { type: 'image', src: '/avatars/Knight.gif' },
    themeColor: '#1675c2ff',
    lore: '身披厚甲的堅盾防線，在陷入逆境時不輕言認輸，有時能給敵人出奇不意的奇襲',
    trait: {
      id: 'Dark knight',
      name: '堅毅防線',
      badge: '不屈',
      trigger: 'PASSIVE',
      description: '若此路對手卡牌基礎戰力高於自身，有效戰力額外 +1。',
      execute: (ctx) => {
        const oppCard = ctx.oppCards[ctx.laneIndex];
        if (oppCard && oppCard.base_level > 2) {
          return {
            bonusEffectiveLevel: 1,
            popupText: '[ 不屈 Spirit of knight ] 逆境激發戰力 +1！'
          };
        }
        return null;
      }
    }
  },

  {
    id: 'duelist_assassin',
    name: '核心刺客',
    base_level: 2,
    level: 2,
    has_trait: true,
    avatar: { type: 'image', src: '/avatars/Assassin.gif' },
    themeColor: '#8f5d07ff',
    lore: '看起來不起眼的樣子讓他在各個戰場自由遊走，只在關鍵時刻做決定性的攻擊',
    trait: {
      id: 'assassin_core',
      name: '中路刺殺',
      badge: '斬首',
      trigger: 'ON_REVEAL',
      description: '若部署於中路 (L1) 且符合禁令，自身有效戰力 +1 (達到 3 點)。',
      execute: (ctx) => {
        if (ctx.laneIndex === 1 && !ctx.isLaneConstraintViolated) {
          return {
            bonusEffectiveLevel: 1,
            popupText: '[ 斬首 CORE ] 中路精準突入戰力 +1！'
          };
        }
        return null;
      }
    }
  },

  {
    id: 'slime_a',
    name: '綠色史萊姆',
    base_level: 2,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/Slime.gif' },
    themeColor: '#26cd3aff',
    lore: '是煉金術士在製作魔藥時最好的夥伴，會吐出平常消化獵物所用的酸性黏液',
  },

  {
    id: 'rapper_music_b',
    name: '饒舌小子',
    base_level: 2,
    level: 2,
    isShopExclusive: true,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/Rapper.gif' },
    themeColor: '#d96caeff',
    lore: '因為有著明星夢所以找了網上的免費伴奏，天天用手機錄音練習。'
  },

  {
    id: 'infantry_b',
    name: '輕裝戰士',
    base_level: 2,
    level: 2,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/Light-weight solider.gif' },
    themeColor: '#c0720dff',
    lore: '步兵在經歷了幾場小戰役後，開始戴上自製的裝備。雖然看起來很簡陋，但他堅持有用'
  },

  {
    id: 'Blue_Alien',
    name: '外星探員',
    base_level: 2,
    level: 2,
    has_trait: true,
    avatar: { type: 'image', src: '/avatars/Blue_Alien.gif' },
    themeColor: '#046697ff',
    lore: '神秘的外星來客，在地球多待幾年後可以進行簡單溝通，才發現其實是個有趣的人',
    isShopExclusive: true,
    trait: {
      id: 'trapper_snare',
      name: '牽制泥沼',
      badge: '牽制',
      trigger: 'ON_REVEAL',
      description: '開牌時，對位之敵方卡牌有效戰力 -1（最低為 0）。',
      execute: (ctx) => {
        const oppCard = ctx.oppCards[ctx.laneIndex];
        if (oppCard) {
          return {
            enemyEffectiveLevelModifier: -1,
            popupText: '[ 牽制 SNARE ] 削弱正對面敵軍 -1！'
          };
        }
        return null;
      }
    }
  },

  // -----------------------------------------------------------------------
  // LV.3 梯隊 (共 4 張：4 純白板)
  // -----------------------------------------------------------------------
  {
    id: 'rook_bastion',
    name: '堅石主塔',
    base_level: 3,
    level: 3,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/Tower.gif' },
    themeColor: '#949095ff',
    lore: '巍峨屹立的要塞，裡面有點陰冷潮濕，但總在那裏提供讓人安心的保護'
  },
  {
    id: 'Tauren',
    name: '盲眼牛頭',
    base_level: 3,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/Tauren.gif' },
    themeColor: '#ca8d47ff',
    isShopExclusive: true,
    lore: '脾氣暴躁的牛頭人，據說有次因為胡亂衝撞傷到眼睛，後來要發脾氣時都會先蒙眼',
  },
  {
    id: 'catapult_siege',
    name: '歐克族人',
    base_level: 3,
    level: 3,
    has_trait: false,
    avatar: { type: 'unicode', src: '/avatars/Ork.gif' },
    themeColor: '#2b7b10ff',
    lore: '具備巨大化技能的重型戰士，雖然看起來很粗魯，但每次問他問題只會說「呵呵」。'
  },
  {
    id: 'bishop_inquisitor',
    name: '聖輝秘僧',
    base_level: 3,
    level: 3,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/Monk.gif' },
    themeColor: '#f88f52ff',
    lore: '執掌肅清戒律的得道高僧，就連走路都會不經意地顯露深厚功力'
  },
  {
    id: 'alchemist_transmute',
    name: '鍊金術士',
    base_level: 3,
    level: 3,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/Alchemist.gif' },
    themeColor: '#9333ea',
    lore: '每次見到他都謙虛地說自己只是喜歡做實驗，但有誰會每次實驗都搞得周遭爆炸不斷'
  },

  // -----------------------------------------------------------------------
  // LV.4 梯隊 (共 3 張：3 純白板高階王牌)
  // -----------------------------------------------------------------------
  {
    id: 'bishop_archon',
    name: '光輝大主教',
    base_level: 4,
    level: 4,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/bishop.gif' },
    themeColor: '#26a69a',
    lore: '執掌教廷最高聖光的神權代表，喜歡在公園裡看小朋友們的嘻笑奔跑'
  },
  {
    id: 'queen_command',
    name: '王國女統領',
    base_level: 4,
    level: 4,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/Queen.gif' },
    themeColor: '#ec407a',
    lore: '軍功赫赫的戰場總指揮，擁有高深莫測的統治力，性情也是陰晴不定。'
  },
  {
    id: 'king_emperor',
    name: '黑曜帝王',
    base_level: 4,
    level: 4,
    has_trait: false,
    avatar: { type: 'image', src: '/avatars/Obsidian Emperor.gif' },
    themeColor: '#ffa726',
    lore: '王國最高統率君主，從沒有人見過脫下王袍的樣子，傳聞是他一人打下王國八成的領地。'
  }
];

// 卡牌索引表
export const CARD_MAP: Record<string, Card> = {};
STANDARD_CARDS.forEach(c => {
  CARD_MAP[c.id] = c;
});

/**
 * 取得一張深拷貝的卡牌（避免同一張牌狀態互串）
 */
export function cloneCard(card: Card, suffix?: string): Card {
  return {
    ...card,
    id: suffix ? `${card.id}_${suffix}` : card.id
  };
}

/**
 * 建立一副全新的 15 張標準戰術牌組 (洗牌後回傳)
 */
export function createStandardDeck(owner: 'player' | 'enemy' = 'player'): Card[] {
  const deck = STANDARD_CARDS.map((c, idx) => cloneCard(c, `${owner}_${idx}`));
  return shuffleDeck(deck);
}

/**
 * 牌組洗牌演算法 (Fisher-Yates)
 */
export function shuffleDeck(deck: Card[]): Card[] {
  const shuffled = [...deck];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

// 相容性匯出
export const INITIAL_CHARACTERS = STANDARD_CARDS.slice(0, 6);
export const ALL_CHARACTERS = STANDARD_CARDS;
export const SHOP_CHARACTERS = STANDARD_CARDS.filter(c => c.has_trait);

export function getCharacter(idOrLevel: string | number): Card {
  const key = idOrLevel.toString();
  return CARD_MAP[key] || STANDARD_CARDS.find(c => c.base_level.toString() === key) || STANDARD_CARDS[0];
}

export function getAllCharacters(): Card[] {
  return [...STANDARD_CARDS];
}

export function getShopCharacters(): Card[] {
  return [...SHOP_CHARACTERS];
}

export function getCharactersByLevel(level: number): Card[] {
  return STANDARD_CARDS.filter(c => c.base_level === level);
}

export function getActivePlayerDeck(): Card[] {
  return createStandardDeck('player');
}

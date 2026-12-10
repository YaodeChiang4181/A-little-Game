import { useState, useEffect, useRef } from 'react';
import './index.css';
import { Card, StanceType, SingleLaneRecord, RoundResolutionResult } from './game/types';
import { initGameSession, prepareAiFlanks, PreparedAiFlanks, resolveStagedTurn, GameSession } from './game/gameService';
import { calculateProjectedScore, MULTIPLIERS } from './game/engine';
import { CardView } from './components/CardView';
import { TerrainBanner } from './components/TerrainBanner';
import { CompendiumModal } from './components/CompendiumModal';
import { SettingsModal } from './components/SettingsModal';
import { TowerView } from './components/TowerView';
import { OnlineLobbyModal } from './components/OnlineLobbyModal';
import { OnlineMatchView } from './components/OnlineMatchView';
import { PixelHeart, PixelCoinIcon, PixelFlame } from './components/PixelIcons';
import { soundManager } from './game/soundManager';
import { createTowerRun, TowerRunState, getTowerHighScore } from './game/towerEngine';
import { ShopModal } from './components/ShopModal';
import { DeckBuilderModal } from './components/DeckBuilderModal';
import { MatchHistoryModal } from './components/MatchHistoryModal';
import { saveMatchRecord } from './game/economy/matchHistory';
import { getWallet, subscribeWallet, addGold, PlayerWallet } from './game/economy/wallet';

const STANCE_LABELS: Record<StanceType, string> = {
  CHARGE: '蓄力攻擊',
  PIERCE: '破防攻擊',
  DEFEND: '防禦'
};

export default function App() {
  const [gameState, setGameState] = useState<'idle' | 'playing' | 'game_over' | 'tower' | 'online_match'>('idle');
  const [session, setSession] = useState<GameSession | null>(null);
  const [towerState, setTowerState] = useState<TowerRunState | null>(null);
  const [highScore, setHighScore] = useState<number>(0);
  const [showDiscardModal, setShowDiscardModal] = useState(false);
  const [showMatchHistory, setShowMatchHistory] = useState(false);

  // 對戰結束時自動寫入個人戰績歷史（透過 session.gameId 自動去重）
  useEffect(() => {
    if (gameState === 'game_over' && session) {
      const result =
        session.playerHp > session.enemyHp
          ? 'WIN'
          : session.playerHp < session.enemyHp
            ? 'LOSS'
            : 'DRAW';

      saveMatchRecord({
        id: session.gameId,
        playedAt: new Date().toLocaleString('zh-TW', { hour12: false }),
        mode: 'STANDARD',
        result,
        playerHp: session.playerHp,
        enemyHp: session.enemyHp,
        rounds: session.roundNumber,
        deckNames: session.playerDeckPool.map(
          (c) => `${c.name}(LV.${c.base_level ?? c.level})`
        ),
      });
    }
  }, [gameState, session]);


  // 雲端連機狀態
  const [showOnlineLobby, setShowOnlineLobby] = useState(false);
  const [onlineRoomCode, setOnlineRoomCode] = useState('');
  const [isOnlineHost, setIsOnlineHost] = useState(false);
  const [urlRoomCode, setUrlRoomCode] = useState('');

  // 初始化讀取本機最高刷塔分與 URL 房間參數
  useEffect(() => {
    setHighScore(getTowerHighScore());

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const room = params.get('room') || params.get('join');
      if (room) {
        setUrlRoomCode(room.trim());
        setShowOnlineLobby(true);
      }
    }
  }, []);

  // 當前手牌（固定 3 張，必全出）
  const [hand, setHand] = useState<Card[]>([]);
  // 當前戰場 3 槽位的佈署 [Lane 0, Lane 1, Lane 2]
  const [deployment, setDeployment] = useState<(Card | null)[]>([null, null, null]);
  // 玩家戰術姿態宣告 (預設 ODD 蓄力充能)
  const [playerStance, setPlayerStance] = useState<StanceType>('CHARGE');
  const [phase, setPhase] = useState<'STANCE_SELECT' | 'PHASE1_FLANKS' | 'PHASE2_CENTER'>('STANCE_SELECT');
  const [phaseSeconds, setPhaseSeconds] = useState(15);
  const [preparedAi, setPreparedAi] = useState<PreparedAiFlanks | null>(null);
  const [playerDiscard, setPlayerDiscard] = useState<Card | null>(null);
  const phaseActionRef = useRef<() => void>(() => undefined);
  // 敵方已揭露之戰術姿態
  const [enemyRevealedStance, setEnemyRevealedStance] = useState<StanceType | null>(null);

  // 連貫動效狀態 (L4 手牌起跳 ➔ L1 戰場砸入 ➔ L2 卡槽高光)
  const [liftingHandIndex, setLiftingHandIndex] = useState<number | null>(null);
  const [animatingSlot, setAnimatingSlot] = useState<number | null>(null);
  const [recallingSlot, setRecallingSlot] = useState<number | null>(null);

  // 防快速連擊與定時器嚴謹管理
  const isDeployingRef = useRef(false);
  const deployTimerRef = useRef<number | null>(null);
  const dropTimerRef = useRef<number | null>(null);
  const recallTimerRef = useRef<number | null>(null);

  // 動畫與結算狀態
  const [isResolving, setIsResolving] = useState(false);
  const [dealStep, setDealStep] = useState(-1);       // 敵方出兵動畫 (0, 1, 2, 3)
  const [resolveStep, setResolveStep] = useState(-1); // 逐格翻牌與結算動畫 (0, 1, 2, 3)
  const [pendingResult, setPendingResult] = useState<RoundResolutionResult | null>(null);
  const [pendingNextSession, setPendingNextSession] = useState<GameSession | null>(null);
  const [laneLogs, setLaneLogs] = useState<SingleLaneRecord[]>([]);

  // 歷史戰況紀錄
  const [history, setHistory] = useState<RoundResolutionResult[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  // 模態彈窗控制
  const [showTutorial, setShowTutorial] = useState(false);
  const [tutorialStep, setTutorialStep] = useState(0);
  const handleTutorialStartBattle = () => {
    // 清理新手教學狀態
    setShowTutorial(false);
    setTutorialStep(0);
    //觸發原本「戰術對決」的進入邏輯
    //如果點「戰術對決」是先開牌組編輯器（對應圖中的 showDeckBuilder）[cite: 9]
    setShowDeckBuilder(true);
    setAllowCustomUpload(true); // 若戰術對決有開啟自訂上傳則一併設定，無則免
  };
  const [showMenu, setShowMenu] = useState(false);
  const [showCompendium, setShowCompendium] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showShop, setShowShop] = useState(false);
  const [showDeckBuilder, setShowDeckBuilder] = useState(false);
  const [allowCustomUpload, setAllowCustomUpload] = useState(false);
  const [inspectedLaneIndex, setInspectedLaneIndex] = useState<number | null>(null);

  // 永久錢包與結算金幣
  const [wallet, setWallet] = useState<PlayerWallet>(getWallet());
  const [earnedGold, setEarnedGold] = useState<{ amount: number; reason: string } | null>(null);

  useEffect(() => {
    const unsub = subscribeWallet((newWallet) => {
      setWallet(newWallet);
    });
    return unsub;
  }, []);

  // 卸載時安全回收連貫動效定時器
  useEffect(() => {
    return () => {
      if (deployTimerRef.current) window.clearTimeout(deployTimerRef.current);
      if (dropTimerRef.current) window.clearTimeout(dropTimerRef.current);
      if (recallTimerRef.current) window.clearTimeout(recallTimerRef.current);
    };
  }, []);

  const clearDeployTimers = () => {
    if (deployTimerRef.current) {
      window.clearTimeout(deployTimerRef.current);
      deployTimerRef.current = null;
    }
    if (dropTimerRef.current) {
      window.clearTimeout(dropTimerRef.current);
      dropTimerRef.current = null;
    }
    if (recallTimerRef.current) {
      window.clearTimeout(recallTimerRef.current);
      recallTimerRef.current = null;
    }
    isDeployingRef.current = false;
    setLiftingHandIndex(null);
    setAnimatingSlot(null);
    setRecallingSlot(null);
  };

  // 初次互動解鎖音訊上下文
  useEffect(() => {
    const handleFirstInteraction = () => {
      soundManager.ensureContext().then(() => {
        soundManager.startBgm();
      });
      window.removeEventListener('click', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
      window.removeEventListener('touchstart', handleFirstInteraction);
    };

    window.addEventListener('click', handleFirstInteraction);
    window.addEventListener('keydown', handleFirstInteraction);
    window.addEventListener('touchstart', handleFirstInteraction);

    return () => {
      window.removeEventListener('click', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
      window.removeEventListener('touchstart', handleFirstInteraction);
    };
  }, []);

  // 勝負與數值展示
  const [displayPlayerHp, setDisplayPlayerHp] = useState(3);
  const [displayEnemyHp, setDisplayEnemyHp] = useState(3);
  const [displayPlayerAtk, setDisplayPlayerAtk] = useState(1);
  const [displayEnemyAtk, setDisplayEnemyAtk] = useState(1);
  const [winner, setWinner] = useState<'player' | 'enemy' | 'draw' | null>(null);

  /**
   * 啟動全新對局 (Best Strategy博弈)
   */
  const startNewGame = () => {
    soundManager.ensureContext();
    soundManager.playSfx('click');
    const newSession = initGameSession();
    setSession(newSession);
    setHand(newSession.playerHand);
    setDeployment([null, null, null]);
    setPlayerStance('CHARGE');
    setPhase('STANCE_SELECT'); setPhaseSeconds(15); setPreparedAi(null); setPlayerDiscard(null);
    setEnemyRevealedStance(null);
    setDisplayPlayerHp(3);
    setDisplayEnemyHp(3);
    setDisplayPlayerAtk(1);
    setDisplayEnemyAtk(1);
    setWinner(null);
    setHistory([]);
    setPendingResult(null);
    setLaneLogs([]);
    setIsResolving(false);
    setDealStep(-1);
    setResolveStep(-1);
    setEarnedGold(null);
    setGameState('playing');
    if (!localStorage.getItem('parity_tutorial_seen_v1')) {
      localStorage.setItem('parity_tutorial_seen_v1', 'true');
      setTutorialStep(0);
      setShowTutorial(true);
    }
  };

  /**
   * 點選手牌：指派至戰場空位
   */
  const handleHandCardClick = (card: Card, index: number) => {
    if (isResolving || isDeployingRef.current) return;
    const emptySlot = phase === 'PHASE1_FLANKS' ? ([0, 2].find(i => deployment[i] === null) ?? -1) :
      (phase === 'PHASE2_CENTER' && deployment[1] === null ? 1 : -1);
    if (emptySlot !== -1) {
      isDeployingRef.current = true;
      soundManager.ensureContext();

      setLiftingHandIndex(index);

      deployTimerRef.current = window.setTimeout(() => {
        const newDeployment = [...deployment];
        newDeployment[emptySlot] = card;
        setDeployment(newDeployment);

        const newHand = [...hand];
        newHand.splice(index, 1);
        if (phase === 'PHASE2_CENTER' && emptySlot === 1) {
          setPlayerDiscard(newHand[0] ?? null);
          setHand([]);
        } else setHand(newHand);

        setLiftingHandIndex(null);
        setAnimatingSlot(emptySlot);

        const count = newDeployment.filter(c => c !== null).length;
        if (count === 2) {
          soundManager.playSfx('deployReady');
        } else {
          soundManager.playSfx('cardDeploy');
        }

        dropTimerRef.current = window.setTimeout(() => {
          setAnimatingSlot(null);
          isDeployingRef.current = false;
          dropTimerRef.current = null;
        }, 200);

        deployTimerRef.current = null;
      }, 80);
    }
  };

  /**
   * 點選戰場槽位：撤回卡牌至手牌區
   */
  const handleSlotClick = (card: Card | null, index: number) => {
    const allowed = phase === 'PHASE1_FLANKS' ? index === 0 || index === 2 : phase === 'PHASE2_CENTER' ? index === 1 : false;
    if (isResolving || card === null || isDeployingRef.current || !allowed) return;
    isDeployingRef.current = true;
    soundManager.ensureContext();
    soundManager.playSfx('cardRecall');

    setRecallingSlot(index);

    recallTimerRef.current = window.setTimeout(() => {
      if (phase === 'PHASE2_CENTER' && index === 1 && playerDiscard) {
        setHand(prev => [...prev, card, playerDiscard]);
        setPlayerDiscard(null);
      } else {
        setHand(prev => [...prev, card]);
      }
      const newDeployment = [...deployment];
      newDeployment[index] = null;
      setDeployment(newDeployment);
      setRecallingSlot(null);
      isDeployingRef.current = false;
      recallTimerRef.current = null;
    }, 80);
  };

  /**
   * 提交佈署並觸發三路對決
   */
  const submitDeployment = () => {
    if (!session || isResolving) return;
    if (phase === 'STANCE_SELECT') {
      setPhase('PHASE1_FLANKS'); setPhaseSeconds(15); soundManager.playSfx('click');
      return;
    }
    if (phase === 'PHASE1_FLANKS') {
      if (!deployment[0] || !deployment[2]) return;
      const prepared = prepareAiFlanks(session, [deployment[0], deployment[2]], playerStance);
      setPreparedAi(prepared);
      setPhase('PHASE2_CENTER'); setPhaseSeconds(8);
      soundManager.playSfx('cardReveal');
      return;
    }
    if (phase !== 'PHASE2_CENTER' || !deployment[0] || !deployment[2] || !deployment[1] || !playerDiscard) return;

    clearDeployTimers();
    setInspectedLaneIndex(null);
    soundManager.ensureContext();
    soundManager.playSfx('startClash');
    setIsResolving(true);

    // 本地純前端引擎即時結算
    const { result, enemyStance, nextSession } = resolveStagedTurn(session, deployment as [Card, Card, Card], playerStance, playerDiscard, preparedAi ?? undefined);

    setPendingResult(result);
    setEnemyRevealedStance(enemyStance);
    setLaneLogs([]);
    setPendingNextSession(nextSession || null);

    // 啟動動畫序列：敵方 3 張卡依序就位
    setDealStep(0);
  };

  // Phase countdown and safe deterministic fallback actions.
  phaseActionRef.current = () => {
    if (phase === 'PHASE1_FLANKS' && session) {
      const missing = [0, 2].filter(i => !deployment[i]);
      const autoCards = [...hand];
      const next = [...deployment];
      missing.forEach(i => { const card = autoCards.shift(); if (card) next[i] = card; });
      setDeployment(next); setHand(autoCards);
      if (next[0] && next[2]) {
        setPreparedAi(prepareAiFlanks(session, [next[0], next[2]], playerStance));
        setPhase('PHASE2_CENTER'); setPhaseSeconds(8);
      }
    } else if (phase === 'PHASE2_CENTER') {
      const legal = hand.filter(c => session?.currentConstraint.check(c) ?? false)
        .sort((a, b) => (b.base_level ?? b.level ?? 1) - (a.base_level ?? a.level ?? 1));
      const center = legal[0] ?? hand[0]; const discard = hand.find(c => c.id !== center?.id);
      if (center && discard && session) {
        const next: [Card, Card, Card] = [deployment[0]!, center, deployment[2]!];
        const { result, enemyStance, nextSession } = resolveStagedTurn(session, next, playerStance, discard, preparedAi ?? undefined);
        setDeployment(next); setPlayerDiscard(discard); setHand([]); setPendingResult(result);
        setEnemyRevealedStance(enemyStance); setPendingNextSession(nextSession ?? null); setLaneLogs([]);
        setIsResolving(true); setDealStep(0);
      }
    }
  };
  useEffect(() => {
    if (gameState !== 'playing' || isResolving || phase === 'STANCE_SELECT') return;
    const timer = window.setInterval(() => setPhaseSeconds(s => {
      if (s <= 1) { window.setTimeout(() => phaseActionRef.current(), 0); return phase === 'PHASE1_FLANKS' ? 15 : 8; }
      return s - 1;
    }), 1000);
    return () => window.clearInterval(timer);
  }, [gameState, phase, isResolving]);

  useEffect(() => {
    if (gameState !== 'playing' || phase !== 'PHASE2_CENTER' || hand.length !== 2 || isResolving) return;
    const sameOptions = hand[0].base_level === hand[1].base_level &&
      (hand[0].trait?.id ?? '') === (hand[1].trait?.id ?? '');
    if (!sameOptions) return;
    const timer = window.setTimeout(() => phaseActionRef.current(), 1500);
    return () => window.clearTimeout(timer);
  }, [gameState, phase, hand, isResolving]);

  // 第一階段動畫：敵方卡片依序飛入就位
  useEffect(() => {
    if (dealStep >= 0 && dealStep < 3) {
      soundManager.playSfx('enemyDeal');
      const timer = setTimeout(() => {
        setDealStep(prev => prev + 1);
      }, 250);
      return () => clearTimeout(timer);
    } else if (dealStep === 3) {
      const timer = setTimeout(() => {
        setResolveStep(0); // 飛入完畢，進入逐路翻牌結算階段
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [dealStep]);

  // 第二階段動畫：逐路翻牌、特性結算、姿態執行
  useEffect(() => {
    if (resolveStep >= 0 && resolveStep < 3 && pendingResult) {
      const currentLane = pendingResult.lanes[resolveStep];
      soundManager.playSfx('cardReveal');

      if (currentLane.traitsTriggered && currentLane.traitsTriggered.length > 0) {
        setTimeout(() => {
          soundManager.playSfx('traitTrigger');
        }, 300);
      }

      setLaneLogs(prev => {
        const newLogs = [...prev];
        newLogs[resolveStep] = currentLane;
        return newLogs;
      });

      const timer = setTimeout(() => {
        setResolveStep(prev => prev + 1);
      }, 1800);

      return () => clearTimeout(timer);
    } else if (resolveStep === 3 && pendingResult) {
      // 三路結算完畢，執行 Phase 4 勝者姿態動作
      const endTimer = setTimeout(() => {
        // 更新數值
        setDisplayPlayerHp(pendingResult.playerHpAfter);
        setDisplayEnemyHp(pendingResult.enemyHpAfter);
        setDisplayPlayerAtk(pendingResult.playerAtkAfter);
        setDisplayEnemyAtk(pendingResult.enemyAtkAfter);

        if (pendingResult.winner === 'player') {
          if (pendingResult.playerStance === 'CHARGE') {
            soundManager.playSfx('victory'); // 蓄力音效
          } else {
            soundManager.playSfx('hitDamage'); // 突擊打擊音效
          }
        } else if (pendingResult.winner === 'enemy') {
          if (pendingResult.enemyStance === 'CHARGE') {
            soundManager.playSfx('traitTrigger');
          } else {
            soundManager.playSfx('hitDamage');
          }
        }

        // 存入戰況歷史
        setHistory(prev => [...prev, pendingResult]);

        const nextRoundTimer = setTimeout(() => {
          if (pendingResult.gameOver) {
            setWinner(pendingResult.gameWinner);
            setGameState('game_over');

            if (pendingResult.gameWinner === 'player') {
              soundManager.playSfx('victory');
              const baseGold = 60;
              const flawlessBonus = pendingResult.playerHpAfter === 3 ? 40 : 0;
              const totalAward = baseGold + flawlessBonus;
              const reason = flawlessBonus > 0 ? '完封大捷 (滿血無損)' : '單局交鋒勝利';
              addGold(totalAward, reason);
              setEarnedGold({ amount: totalAward, reason });
              setTimeout(() => soundManager.playSfx('coin'), 700);
            } else if (pendingResult.gameWinner === 'enemy') {
              soundManager.playSfx('defeat');
              const award = 20;
              addGold(award, '奮戰慰問軍餉');
              setEarnedGold({ amount: award, reason: '奮戰慰問軍餉' });
              setTimeout(() => soundManager.playSfx('coin'), 700);
            } else {
              soundManager.playSfx('click');
              const award = 30;
              addGold(award, '平局平分獎金');
              setEarnedGold({ amount: award, reason: '平局平分獎金' });
            }
          } else {
            // 過渡至下一回合
            if (pendingNextSession) {
              setSession(pendingNextSession);
              setHand(pendingNextSession.playerHand);
              setPendingNextSession(null);
            }
            setDeployment([null, null, null]);
            setPhase('STANCE_SELECT'); setPhaseSeconds(15); setPreparedAi(null); setPlayerDiscard(null);
            setEnemyRevealedStance(null);
          }

          setDealStep(-1);
          setResolveStep(-1);
          setIsResolving(false);
          setPendingResult(null);
          setLaneLogs([]);
        }, 2200);

        return () => clearTimeout(nextRoundTimer);
      }, 500);

      return () => clearTimeout(endTimer);
    }
  }, [resolveStep, pendingResult]);

  // 16x16 點陣像素心之容器
  const renderHearts = (hp: number, max: number = 3, size: number = 16) => {
    if (hp > 3) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}>
          <PixelHeart filled={hp > 0} size={size} />
          <span style={{ color: hp > 0 ? '#ef4444' : '#64748b', fontWeight: 'bold', fontSize: `${Math.max(11, size - 3)}px` }}>
            ×{hp}
          </span>
        </span>
      );
    }
    return Array.from({ length: 3 }).map((_, i) => (
      <span key={i} style={{ display: 'inline-flex', marginRight: '3px' }}>
        <PixelHeart filled={i < hp} size={size} />
      </span>
    ));
  };

  const isDeployReady = phase === 'STANCE_SELECT' ? true : phase === 'PHASE1_FLANKS'
    ? Boolean(deployment[0] && deployment[2])
    : Boolean(deployment[0] && deployment[2] && deployment[1] && playerDiscard);
  const currentConstraint = session?.currentConstraint;

  // 即時預估己方戰力
  const projected = session && currentConstraint
    ? calculateProjectedScore(deployment, currentConstraint)
    : { total: 0, laneScores: [0, 0, 0], violations: [false, false, false] };

  // 專業像素風格無 Emoji 教學頁面
  const TUTORIAL_PAGES = [
    {
      title: "[ 三路戰場與兩階段出牌 ]",
      text: "每回合抽滿 4 張手牌，採兩階段出牌：\n1. 第一階段 (15秒)：先選 2 張蓋牌部署至左翼 (×1) 與右翼 (×1)，開牌結算左右詞綴。\n2. 第二階段 (8秒)：依側翼分差，從剩餘 2 張選 1 張打入中路 (×2 帶禁令)，另 1 張公開棄置！",
      graphic: (
        <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', fontSize: '12px', width: '100%' }}>
          <div style={{ flex: 1, padding: '8px 4px', border: '2px solid #64748b', background: '#090d16', textAlign: 'center' }}>
            左翼詞綴<br /><span style={{ color: '#ffcc00' }}>×1 先手</span>
          </div>
          <div style={{ flex: 1.2, padding: '8px 4px', border: '2px solid #fbbf24', background: '#18181b', textAlign: 'center' }}>
            中路核心<br /><span style={{ color: '#fbbf24', fontWeight: 'bold' }}>×2 決戰</span>
          </div>
          <div style={{ flex: 1, padding: '8px 4px', border: '2px solid #64748b', background: '#090d16', textAlign: 'center' }}>
            右翼詞綴<br /><span style={{ color: '#ffcc00' }}>×1 先手</span>
          </div>
        </div>
      )
    },
    {
      title: "[ 戰前三態宣告：蓄力・破防・防禦 ]",
      text: "每回合開戰前，雙方秘密宣告三種戰術姿態（總戰力勝出方才可發動攻擊）：\n[ 蓄力攻擊 ]：首次勝出蓄力，下次帶蓄力攻擊造成 3 點傷害！\n[ 破防攻擊 ]：勝出造成 1 點傷害（蓄力時 3 傷），且完全無視對手防禦！\n[ 防禦 ]：若本回合戰敗，抵擋對手一般/蓄力攻擊 1 點傷害。",
      graphic: (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', background: 'rgba(15,23,42,0.8)', padding: '10px', border: '2px solid #334155' }}>
          <div style={{ color: '#fbbf24', fontWeight: 'bold' }}>[ 蓄力攻擊 ] 蓄勢疊加 ➔ 下次勝出爆發 3 點重擊</div>
          <div style={{ color: '#f87171', fontWeight: 'bold' }}>[ 破防攻擊 ] 穩定斬擊 ➔ 完全穿透敵方防禦減傷</div>
          <div style={{ color: '#60a5fa', fontWeight: 'bold' }}>[ 防禦姿態 ] 穩健減傷 ➔ 戰敗時抵擋 1 點非破防傷害</div>
        </div>
      )
    },
    {
      title: "[ 左右環境詞綴與中路禁令 ]",
      text: "開局為左右翼隨機分配不重複環境詞綴（泥濘反轉、共鳴祭壇、絞肉機、先鋒營地等）！\n中路 (Lane 1) 享有 ×2 關鍵倍率，但每回合受專屬禁令限制，違規者戰力歸 0。",
      graphic: (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: '#cbd5e1' }}>
          <div>• 【暗影盜賊】(LV.1)：於邊翼 (L0/L2) 戰力 +1</div>
          <div>• 【核心刺客】(LV.2)：於中路 (L1) 符合禁令時戰力 +1</div>
          <div>• 【不屈鐵衛】(LV.2)：面對高階強敵時激發不屈 +1</div>
        </div>
      )
    },
    {
      title: "[ 勝利條件與同分仲裁 ]",
      text: "1. 擊殺勝利：任一方生命歸零立即獲勝！\n2. 回合上限：打滿 5 回合生命較高者獲勝。\n3. 平局仲裁：HP 相同比「第 5 回合總積分」；仍相同比「5 回合累積總積分」；全同則平局！",
      graphic: (
        <div style={{ padding: '8px', border: '1px dashed #fbbf24', background: '#090d16', fontSize: '12px', color: '#fbbf24', textAlign: 'center' }}>
          [ 5 回合定勝負 · 3 點生命 · 9 張循環牌庫 ]
        </div>
      )
    }
  ];

  // 若當前處於【一命通關 (刷塔模式)】
  if (gameState === 'tower' && towerState) {
    return (
      <TowerView
        initialState={towerState}
        onExit={() => {
          setGameState('idle');
          setHighScore(getTowerHighScore());
        }}
        onRestart={() => {
          const newTower = createTowerRun();
          setTowerState(newTower);
        }}
      />
    );
  }

  // 若當前處於【雲端連線對戰】
  if (gameState === 'online_match') {
    return (
      <OnlineMatchView
        roomCode={onlineRoomCode}
        isHost={isOnlineHost}
        onExit={() => {
          setGameState('idle');
        }}
      />
    );
  }

  return (
    <div className="game-wrapper">

      {/* 電腦版頂部左側導覽按鈕（圖鑑 + 設定） */}
      <div
        className="desktop-only"
        style={{
          position: 'fixed',
          top: '16px',
          left: '16px',
          display: 'flex',
          gap: '10px',
          alignItems: 'center',
          zIndex: 50,
        }}
      >
        <button
          className="compendium-btn"
          style={{ position: 'static' }}
          onClick={() => {
            soundManager.playSfx('click');
            setShowCompendium(true);
          }}
        >
          [ 圖鑑 ]
        </button>
        {gameState === 'idle' && (
          <button
            className="settings-btn"
            style={{ position: 'static' }}
            onClick={() => {
              soundManager.playSfx('click');
              setShowSettings(true);
            }}
            title="開啟系統設定"
          >
            [ 設定 ]
          </button>
        )}
      </div>

      {/* 電腦版右上角導覽控制區 */}
      <div className="desktop-top-right-nav desktop-only">
        <div
          className="gold-badge-chip"
          onClick={() => {
            soundManager.playSfx('click');
            setShowShop(true);
          }}
          title="點擊開啟軍需商城"
        >
          <PixelCoinIcon size={14} />
          <span>{wallet.gold.toLocaleString()} G</span>
        </div>

        <button
          onClick={() => {
            soundManager.playSfx('click');
            setShowMatchHistory(true);
          }}
          style={{
            padding: '8px 14px',
            background: 'rgba(15, 23, 42, 0.9)',
            border: '2px solid #38bdf8',
            color: '#38bdf8',
            fontFamily: 'inherit',
            fontWeight: 'bold',
            cursor: 'pointer',
            boxShadow: '0 0 8px rgba(56, 189, 248, 0.25)',
          }}
        >
          [ 戰績 ]
        </button>

        {gameState === 'playing' && !showTutorial && !showMenu && (
          <button
            className="help-btn"
            onClick={() => {
              soundManager.playSfx('click');
              setShowMenu(true);
            }}
            style={{ display: 'flex', flexDirection: 'column', padding: '8px' }}
          >
            <div style={{ width: '24px', height: '4px', background: '#fff', margin: '2px 0' }} />
            <div style={{ width: '24px', height: '4px', background: '#fff', margin: '2px 0' }} />
            <div style={{ width: '24px', height: '4px', background: '#fff', margin: '2px 0' }} />
          </button>
        )}
      </div>

      {/* 手機版頂部導覽列 */}
      <header
        className="mobile-header-bar mobile-only"
        style={{
          display: 'flex',
          flexDirection: 'row',
          flexWrap: 'nowrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          width: '100%',
          padding: '8px 10px',
          boxSizing: 'border-box',
          gap: '4px',
        }}
      >
        {/* 1. 左側：主選單顯示 [圖鑑] + [設定]；對戰局內只留 [圖鑑] */}
        <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexShrink: 0, width: 'auto' }}>
          <button
            className="mobile-btn"
            onClick={() => {
              soundManager.playSfx('click');
              setShowCompendium(true);
            }}
          >
            [ 圖鑑 ]
          </button>
          {gameState === 'idle' && (
            <button
              className="mobile-btn"
              style={{ width: 'auto', whiteSpace: 'nowrap', padding: '5px 7px', fontSize: '11px', borderColor: '#00ffcc', color: '#00ffcc' }}
              onClick={() => {
                soundManager.playSfx('click');
                setShowSettings(true);
              }}
            >
              [ 設定 ]
            </button>
          )}
        </div>

        {/* 2. 中間：主選單顯示金幣；對戰局內自動切換為 [ 回合 X / 5 ] */}
        {gameState === 'idle' ? (
          <div
            className="gold-badge-chip"
            style={{ width: 'auto', whiteSpace: 'nowrap', flexShrink: 0, padding: '5px 7px', fontSize: '11px' }}
            onClick={() => {
              soundManager.playSfx('click');
              setShowShop(true);
            }}
          >
            <PixelCoinIcon size={12} />
            <span>{wallet.gold.toLocaleString()} G</span>
          </div>
        ) : (
          <div style={{ fontSize: '11px', color: currentConstraint?.color || '#fbbf24', fontFamily: 'inherit', fontWeight: 'bold' }}>
            [ 回合 {session?.roundNumber || 1} / 5 ]
          </div>
        )}

        {/* 3. 右側：主選單顯示 [戰績]；對戰局內顯示 [選單]（戰況選單 MENU） */}
        {gameState === 'idle' ? (
          <button
            className="mobile-btn"
            style={{ width: 'auto', whiteSpace: 'nowrap', flexShrink: 0, padding: '5px 7px', fontSize: '11px', borderColor: '#38bdf8', color: '#38bdf8' }}
            onClick={() => {
              soundManager.playSfx('click');
              setShowMatchHistory(true);
            }}
          >
            [ 戰績 ]
          </button>
        ) : (
          <button
            className="mobile-btn menu-btn"
            onClick={() => {
              soundManager.playSfx('click');
              setShowMenu(true);
            }}
          >
            [ 選單 ]
          </button>
        )}
      </header>

      {/* ========================================================================= */}
      {/* 1. 遊戲開始畫面 (Idle State)                                              */}
      {/* ========================================================================= */}
      {gameState === 'idle' && (
        <div className="start-screen">
          <h1 className="title">[ Best Strategy ]</h1>
          <div className="subtitle">3-LANE CARD GAME</div>
          {/* 中央主視覺插槽（未來可直接放入 <img /> 或 Canvas 動畫） */}
          <div
            className="hero-visual-slot"
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '100%',
              minHeight: '180px',
              margin: '16px 0',
            }}
          >
            {/* 之後將主視覺圖片放在這裡即可，按鈕會自動維持在畫面下方 */}
          </div>
          <div
            className="mode-selection-grid">
            <button
              className="mode-btn mode-single"
              onClick={startNewGame}
            >
              <span className="mode-btn-title">[ 戰術對決 ]</span>
              <span className="mode-btn-desc">編輯牌組進行對戰</span>
            </button>

            <button
              className="mode-btn mode-online"
              onClick={() => {
                soundManager.playSfx('click');
                setShowOnlineLobby(true);
              }}
            >
              <span className="mode-btn-title">[ 雲端連機 ]</span>
              <span className="mode-btn-desc">P2P 真人及時交鋒</span>
            </button>

            <button
              className="mode-btn mode-tower"
              onClick={() => {
                soundManager.playSfx('click');
                const newTower = createTowerRun();
                setTowerState(newTower);
                setGameState('tower');
              }}
            >
              <span className="mode-btn-title">[ 一命通關 ]</span>
              <span className="mode-btn-desc">五層試煉 · 體驗冒險 {highScore > 0 ? ` (最高分: ${highScore.toLocaleString()})` : ''}</span>
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. 主戰鬥畫面 (Playing / Game Over State)                                 */}
      {/* ========================================================================= */}
      {(gameState === 'playing' || gameState === 'game_over') && (
        <div className="battle-layout">
          {/* 左側面板：玩家 HUD 與戰備手牌 */}
          <aside className="sidebar player-sidebar">
            <div className="hud player-hud">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ fontSize: '14px', fontWeight: 'bold', color: '#00ffcc', letterSpacing: '0.5px' }}>
                  [ 己方陣容 ]
                </span>
                <span style={{ fontSize: '11px', color: '#94a3b8', fontFamily: 'monospace' }}>
                  待抽牌: {session?.playerDeck.length || 0}張
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>生命:</span>
                <div className="hp-bar">{renderHearts(displayPlayerHp, 16)}</div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>蓄力狀態:</span>
                {(session?.playerChargeStack === 1 || displayPlayerAtk > 1) ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      fontWeight: 'bold',
                      padding: '2px 6px',
                      background: '#7c2d12',
                      color: '#fde047',
                      border: '1px solid #f97316'
                    }}
                  >
                    [ 已蓄力 · 下次 3 傷 ]
                  </span>
                ) : (
                  <span
                    style={{
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      fontWeight: 'bold',
                      padding: '2px 6px',
                      background: '#1e293b',
                      color: '#94a3b8',
                      border: '1px solid #334155'
                    }}
                  >
                    [ 常態 · 未蓄力 ]
                  </span>
                )}
              </div>
            </div>

            {/* 戰術姿態選擇器 */}
            <div
              style={{
                background: '#090d16',
                border: '2px solid #334155',
                padding: '8px',
                marginBottom: '10px'
              }}
            >
              <div style={{ fontSize: '11px', color: '#cbd5e1', fontWeight: 'bold', marginBottom: '6px' }}>
                [ 戰術姿態宣告 (盲選) ]
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {([['CHARGE', '蓄力攻擊', '蓄力成功後攻擊造成 3 傷'], ['PIERCE', '破防攻擊', '獲勝造成 1 傷並無視防禦'], ['DEFEND', '防禦', '戰敗時抵擋 1 點傷害']] as [StanceType, string, string][]).map(([stance, label, hint]) => (
                  <button key={stance} type="button" disabled={isResolving || phase !== 'STANCE_SELECT'} onClick={() => { soundManager.playSfx('click'); setPlayerStance(stance); }}
                    style={{ padding: '6px 8px', textAlign: 'left', fontFamily: 'var(--font-pixel)', fontSize: '11px', cursor: isResolving ? 'not-allowed' : 'pointer', background: playerStance === stance ? '#854d0e' : '#18181b', color: playerStance === stance ? '#fef08a' : '#94a3b8', border: `2px solid ${playerStance === stance ? '#eab308' : '#27272a'}` }}>
                    <div style={{ fontWeight: 'bold' }}>{playerStance === stance ? '▶ ' : '  '}[ {label} ]</div><div style={{ fontSize: '9px', opacity: 1, marginTop: '2px' }}>{hint}</div>
                  </button>
                ))}
              </div>
              <div style={{ color: '#fbbf24', fontSize: '10px', marginTop: '8px', textAlign: 'center' }}>
                {phase === 'STANCE_SELECT' ? '選擇姿態後確認，進入左右路佈陣' : `已宣告：${STANCE_LABELS[playerStance]} · ${phase === 'PHASE1_FLANKS' ? `左右路 ${phaseSeconds}s` : `中路 ${phaseSeconds}s`}`}
              </div>
              {phase !== 'STANCE_SELECT' && <div style={{ height: '5px', background: '#111827', marginTop: '5px', border: '1px solid #334155' }}><div style={{ height: '100%', width: `${phaseSeconds / (phase === 'PHASE1_FLANKS' ? 15 : 8) * 100}%`, background: phaseSeconds <= 4 ? '#ef4444' : '#fbbf24', transition: 'width 1s steps(10,end)' }} /></div>}
            </div>

            {/* 四張手牌：先佈置兩側，再選中路並公開棄牌 */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>本回合戰備手牌:</span>
                <span style={{ fontSize: '10px', color: '#00ffcc', fontFamily: 'monospace' }}>
                  {hand.length === 0 ? '[ 已全部就位 ]' : `手牌剩餘 ${hand.length} 張`}
                </span>
              </div>

              <div className="hand-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '6px' }}>
                {hand.map((card, idx) => (
                  <CardView
                    key={card.id}
                    character={card}
                    color="white"
                    isLiftingOff={liftingHandIndex === idx}
                    onClick={() => handleHandCardClick(card, idx)}
                  />
                ))}
              </div>
              <div onClick={() => setShowDiscardModal(true)} style={{ marginTop: '8px', padding: '6px', border: '1px dashed #64748b', background: 'rgba(2,6,23,.75)', minHeight: '62px' }}>
                <div style={{ cursor: 'pointer', color: '#fbbf24', fontSize: '10px', marginBottom: '4px' }}>點擊檢視逐回合明細 {(session?.playerDiscardPile.length ?? 0) + (playerDiscard ? 1 : 0)} / 敵方 {(session?.enemyDiscardPile.length ?? 0) + (pendingResult?.enemyDiscard ? 1 : 0)}</div>
                {playerDiscard && <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}><CardView character={playerDiscard} color="white" isDiscarding /> <span style={{ color: '#cbd5e1', fontSize: '10px' }}>本回合我方：{playerDiscard.name}</span></div>}
                {pendingResult?.enemyDiscard && <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '4px' }}><CardView character={pendingResult.enemyDiscard} color="black" isDiscarding /> <span style={{ color: '#cbd5e1', fontSize: '10px' }}>本回合敵方：{pendingResult.enemyDiscard.name}</span></div>}
                {!playerDiscard && (session?.playerDiscardPile.length || session?.enemyDiscardPile.length) ? (
                  <div style={{ fontSize: '10px', color: '#94a3b8', lineHeight: 1.5 }}>
                    {session?.playerDiscardPile.length ? <div>我方已棄：{session.playerDiscardPile.map(c => `${c.name}(${c.base_level})`).join('、')}</div> : null}
                    {session?.enemyDiscardPile.length ? <div>敵方已棄：{session.enemyDiscardPile.map(c => `${c.name}(${c.base_level})`).join('、')}</div> : null}
                  </div>
                ) : !playerDiscard ? (
                  <span style={{ color: '#64748b', fontSize: '10px' }}>本回合中路選牌後，另一張牌會公開移入此處。</span>
                ) : null}
              </div>
            </div>

            {/* 即時預估戰力與出征按鈕 */}
            <div style={{ marginTop: '10px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  background: '#0f172a',
                  padding: '6px 8px',
                  border: '1px solid #334155',
                  marginBottom: '8px',
                  fontSize: '11px'
                }}
              >
                <span style={{ color: '#94a3b8' }}>{phase === 'PHASE1_FLANKS' ? '左右路暫估戰力:' : '目前部署戰力:'}</span>
                <span style={{ color: '#fbbf24', fontWeight: 'bold', fontFamily: 'monospace', fontSize: '13px' }}>
                  {projected.total} PTS
                </span>
              </div>

              {phase === 'PHASE2_CENTER' && preparedAi && (
                <div style={{ marginBottom: '8px', padding: '7px', background: '#0b1220', border: '1px solid #fbbf24', color: '#fde68a', fontSize: '10px', textAlign: 'center' }}>
                  側翼淨勝分 {preparedAi.flankSummary.flankMargin >= 0 ? '+' : ''}{preparedAi.flankSummary.flankMargin} · 中路至少需領先 {Math.max(0, Math.floor(-preparedAi.flankSummary.flankMargin / 2) + 1)} 級才可反超攻擊
                </div>
              )}

              <button
                className={`btn deploy-btn ${isDeployReady && !isResolving ? 'ready' : ''}`}
                disabled={!isDeployReady || isResolving}
                onClick={submitDeployment}
                style={{ width: '100%', padding: '10px', fontSize: '13px' }}
              >
                {isResolving ? '交鋒演繹中...' : phase === 'STANCE_SELECT' ? '[ 確認姿態並開始佈陣 ]' : phase === 'PHASE1_FLANKS' ? (isDeployReady ? '[ 翻開左右陣線 ]' : `左右佈陣 · ${phaseSeconds}s`) : (isDeployReady ? '[ 中路出牌並結算 ]' : `選擇中路牌 · ${phaseSeconds}s`)}
              </button>

            </div>
          </aside>

          {/* 中央主戰場 (三路架構) */}
          <main className="battleground">
            {/* 頂部中路禁令戰術情報橫條 */}
            <div
              className="terrain-stage-intel-bar"
              style={{
                borderColor: currentConstraint ? currentConstraint.color : '#ffffff',
                marginBottom: '10px',
                padding: '6px 12px',
                outlineColor: currentConstraint ? currentConstraint.color : '#ffffff', // 補上這行覆蓋原本的固定黃色
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                <span style={{ color: currentConstraint?.color || '#fbbf24', fontWeight: 'bold', fontSize: '11px' }}>
                  [ 回合 {session?.roundNumber || 1} / 5 ]
                </span>
                <span style={{ color: currentConstraint?.color || '#fff', fontWeight: 'bold', fontSize: '12px' }}>
                  中路禁令：{currentConstraint?.name || '無禁令'}
                </span>
                <span style={{ color: '#94a3b8', fontSize: '10px' }}>
                  中路戰力享受 ×2 倍率
                </span>
              </div>
              <div style={{ fontSize: '10px', color: '#cbd5e1', marginTop: '2px', textAlign: 'center' }}>
                {currentConstraint?.description}
              </div>
            </div>

            {/* 點擊戰場橫幅展開之詞綴情報條 */}
            {inspectedLaneIndex !== null && (() => {
              const targetTerrain = inspectedLaneIndex === 0 ? session?.leftTerrain : inspectedLaneIndex === 2 ? session?.rightTerrain : undefined;
              const title = inspectedLaneIndex === 1
                ? `中路核心 · ${currentConstraint?.name || '無禁令'}`
                : `${inspectedLaneIndex === 0 ? '左翼' : '右翼'} · ${targetTerrain?.name || '常規陣線'}`;
              const desc = inspectedLaneIndex === 1
                ? (currentConstraint?.description || '中路戰力享受 ×2 倍率。')
                : (targetTerrain?.description || '常規推進陣線，乘數倍率 ×1。');
              const color = inspectedLaneIndex === 1 ? (currentConstraint?.color || '#fbbf24') : (targetTerrain?.color || '#64748b');
              return (
                <div
                  className="terrain-stage-intel-bar"
                  onClick={() => setInspectedLaneIndex(null)}
                  style={{ '--intel-color': color, marginBottom: '8px' } as React.CSSProperties}
                >
                  <span style={{ color, fontWeight: 'bold' }}>[ {title} · ×{MULTIPLIERS[inspectedLaneIndex]} ]</span>
                  <span style={{ color: '#cbd5e1' }}>{desc}</span>
                  <span style={{ marginLeft: 'auto', color: '#64748b', fontSize: '10px' }}>[ 點擊收起 ]</span>
                </div>
              );
            })()}

            {/* 三路戰場卡槽 */}
            <div className="battlefields-container" style={{ gap: '10px' }}>
              {[0, 1, 2].map(laneIdx => {
                const mult = MULTIPLIERS[laneIdx];
                const pCard = deployment[laneIdx];
                const laneRecord = laneLogs[laneIdx];
                const isLaneResolved = Boolean(resolveStep > laneIdx && laneRecord);
                const isLaneCurrent = resolveStep === laneIdx;
                const isViolated = Boolean(pCard && laneIdx === 1 && currentConstraint && !currentConstraint.check(pCard));
                const aiFlankCard = phase === 'PHASE2_CENTER' && preparedAi && (laneIdx === 0 ? preparedAi.enemyFlanks[0] : laneIdx === 2 ? preparedAi.enemyFlanks[1] : null);
                const midColor = currentConstraint?.color || '#fbbf24';

                return (
                  <div
                    key={laneIdx}
                    className={`field-slot ${laneIdx === 1 ? 'core-lane' : ''}`}
                    style={{
                      '--lane-color': midColor,
                      border: laneIdx === 1 ? `2px solid ${midColor}` : '1px solid #334155',
                      background: laneIdx === 1 ? 'rgba(24, 24, 27, 0.7)' : 'rgba(9, 13, 22, 0.7)',
                      opacity: phase === 'PHASE2_CENTER' && laneIdx !== 1 ? 0.62 : 1,
                      transform: phase === 'PHASE2_CENTER' && laneIdx === 1 ? 'scale(1.08)' : undefined,
                      zIndex: phase === 'PHASE2_CENTER' && laneIdx === 1 ? 3 : 1,
                      position: 'relative'
                    } as React.CSSProperties}
                  >
                    {/* 戰場路名與倍率標籤 */}
                    <TerrainBanner
                      terrain={laneIdx === 0 ? session?.leftTerrain : laneIdx === 2 ? session?.rightTerrain : undefined}
                      laneIndex={laneIdx}
                      multiplier={mult}
                      constraint={laneIdx === 1 ? currentConstraint : undefined}
                      isSelected={inspectedLaneIndex === laneIdx}
                      onSelect={() => setInspectedLaneIndex(prev => prev === laneIdx ? null : laneIdx)}
                    />

                    {/* 敵方槽位 */}
                    <div className="slot-card-box enemy-box">
                      {isResolving && dealStep >= laneIdx ? (
                        <CardView
                          character={pendingResult ? pendingResult.lanes[laneIdx].enemyCard : null}
                          color="black"
                          isRevealed={Boolean(isLaneResolved)}
                          isClashing={isLaneCurrent}
                          isViolatedConstraint={isLaneResolved ? (pendingResult?.lanes[laneIdx]?.isEnemyViolatedConstraint ?? false) : false}
                          effectiveLevel={isLaneResolved ? pendingResult?.lanes[laneIdx].enemyEffectiveLevel : undefined}
                        />
                      ) : aiFlankCard ? (
                        <CardView character={aiFlankCard} color="black" />
                      ) : (
                        <div className="card-placeholder enemy">?</div>
                      )}
                    </div>

                    {/* 中央對抗戰力展示 */}
                    <div className="vs-indicator">
                      {phase === 'PHASE2_CENTER' && laneIdx !== 1 && preparedAi ? (() => {
                        const laneDiff = laneIdx === 0
                          ? preparedAi.flankSummary.leftPlayerScore - preparedAi.flankSummary.leftEnemyScore
                          : preparedAi.flankSummary.rightPlayerScore - preparedAi.flankSummary.rightEnemyScore;
                        const color = laneDiff > 0 ? '#00ffcc' : laneDiff < 0 ? '#ff4747' : '#fbbf24';
                        return (
                          <span style={{ color, fontSize: '11px', fontWeight: 'bold', fontFamily: 'monospace' }}>
                            [ 淨勝 {laneDiff > 0 ? `+${laneDiff}` : laneDiff} ]
                          </span>
                        );
                      })() : isLaneResolved ? (
                        <div style={{ fontSize: '11px', fontFamily: 'monospace', fontWeight: 'bold' }}>
                          <span style={{ color: '#00ffcc' }}>{laneRecord.playerScore}</span>
                          <span style={{ color: '#64748b', margin: '0 4px' }}>VS</span>
                          <span style={{ color: '#ff4747' }}>{laneRecord.enemyScore}</span>
                        </div>
                      ) : (
                        <span style={{ color: '#64748b', fontSize: '11px' }}>VS</span>
                      )}
                    </div>

                    {/* 己方槽位 */}
                    <div
                      className={`slot-card-box player-box ${animatingSlot === laneIdx ? 'slot-lock-flash' : ''}`}
                      onClick={() => handleSlotClick(pCard, laneIdx)}
                    >
                      {pCard ? (
                        <CardView
                          character={pCard}
                          color="white"
                          isDropIn={animatingSlot === laneIdx}
                          isRecalling={recallingSlot === laneIdx}
                          isViolatedConstraint={isViolated}
                          effectiveLevel={isLaneResolved ? laneRecord.playerEffectiveLevel : undefined}
                        />
                      ) : laneIdx === 1 && phase === 'PHASE1_FLANKS' ? (
                        <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#fbbf24', background: 'repeating-linear-gradient(135deg,rgba(148,163,184,.15) 0 6px,rgba(2,6,23,.7) 6px 12px)', border: '2px dashed #64748b', fontSize: '11px', letterSpacing: '2px' }}>
                          [ 鐵鍊鎖定 ]
                        </div>
                      ) : (
                        <div className="card-placeholder player">{laneIdx === 1 && phase === 'PHASE2_CENTER' ? '點擊放置中路牌' : '點擊放置'}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 即時算式推演與交鋒特報條 */}
            <div className="clash-result-banner" style={{ marginTop: '12px', minHeight: '60px' }}>
              {isResolving && pendingResult ? (
                <div>
                  <div style={{ fontSize: '12px', color: '#ffcc00', fontWeight: 'bold', marginBottom: '4px' }}>
                    {resolveStep < 3 ? `[ 第 ${resolveStep + 1} 路交鋒校驗中... ]` : '[ 總戰力對決裁定 ]'}
                  </div>
                  {resolveStep >= 3 && (
                    <div style={{ fontSize: '13px', color: '#fff', letterSpacing: '0.5px' }}>
                      己方總戰力 <strong style={{ color: '#00ffcc' }}>{pendingResult.playerTotalScore}</strong> PTS  VS  敵軍總戰力 <strong style={{ color: '#ff4747' }}>{pendingResult.enemyTotalScore}</strong> PTS
                      <div style={{ fontSize: '11px', color: '#facc15', marginTop: '4px' }}>
                        {pendingResult.winnerActionText}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ color: '#64748b', fontSize: '11px' }}>
                  {phase === 'STANCE_SELECT'
                    ? '[ 戰備指引 ] 請先宣告本回合戰術姿態（蓄力攻擊 / 破防攻擊 / 防禦），確認後進入左右路佈陣。'
                    : phase === 'PHASE1_FLANKS'
                      ? '[ 階段一 · 左右佈陣 ] 從 4 張手牌挑選 2 張蓋牌部署至左翼與右翼（15 秒）。'
                      : '[ 階段二 · 中路決戰 ] 從剩餘 2 張挑選 1 張打入中路 ×2 核心，另 1 張將公開棄置（8 秒）。'}
                </div>
              )}
            </div>
          </main>

          {/* 右側面板：對手 HUD 與戰備狀態 */}
          <aside className="sidebar enemy-sidebar">
            <div className="hud enemy-hud">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ fontSize: '14px', fontWeight: 'bold', color: '#ff4747', letterSpacing: '0.5px' }}>
                  [ 敵軍斥候隊 ]
                </span>
                <span style={{ fontSize: '11px', color: '#94a3b8', fontFamily: 'monospace' }}>
                  待抽牌: {session?.enemyDeck.length || 0}張
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>生命:</span>
                <div className="hp-bar">{renderHearts(displayEnemyHp, 16)}</div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>蓄力狀態:</span>
                {(session?.enemyChargeStack === 1 || displayEnemyAtk > 1) ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      fontWeight: 'bold',
                      padding: '2px 6px',
                      background: '#7c2d12',
                      color: '#fde047',
                      border: '1px solid #f97316'
                    }}
                  >
                    [ 已蓄力 · 下次 3 傷 ]
                  </span>
                ) : (
                  <span
                    style={{
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      fontWeight: 'bold',
                      padding: '2px 6px',
                      background: '#1e293b',
                      color: '#94a3b8',
                      border: '1px solid #334155'
                    }}
                  >
                    [ 常態 · 未蓄力 ]
                  </span>
                )}
              </div>
            </div>

            {/* 敵方姿態展示 */}
            <div
              style={{
                background: '#090d16',
                border: '2px solid #334155',
                padding: '8px',
                marginBottom: '10px'
              }}
            >
              <div style={{ fontSize: '11px', color: '#cbd5e1', fontWeight: 'bold', marginBottom: '6px' }}>
                [ 敵方戰術姿態 ]
              </div>
              <div
                style={{
                  padding: '8px',
                  background: '#18181b',
                  border: '1px solid #27272a',
                  textAlign: 'center',
                  fontFamily: 'monospace',
                  fontSize: '12px'
                }}
              >
                {enemyRevealedStance ? (
                  <span style={{ color: enemyRevealedStance === 'CHARGE' ? '#fbbf24' : '#f87171', fontWeight: 'bold' }}>
                    [ {enemyRevealedStance === 'CHARGE' ? '蓄力攻擊' : enemyRevealedStance === 'PIERCE' ? '破防攻擊' : '防禦'} ]
                  </span>
                ) : (
                  <span style={{ color: '#64748b' }}>[ ？？？ · 隱蔽宣告 ]</span>
                )}
              </div>
            </div>

            {/* 敵方手牌 (背面展示) */}
            {(() => {
              const enemyHandCount = isResolving ? 0 : phase === 'PHASE2_CENTER' ? 2 : 4;
              return (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                  <div style={{ fontSize: '11px', color: '#94a3b8', marginBottom: '4px' }}>
                    敵方當前手牌 ({enemyHandCount} 張):
                  </div>
                  <div className="hand-grid" style={{ gridTemplateColumns: '4, minmax(0, 1fr)', gap: '6px' }}>
                    {Array.from({ length: enemyHandCount }).map((_, i) => (
                      <div
                        key={i}
                        className="card black-piece"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '16px',
                          color: '#64748b'
                        }}
                      >
                        ?
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </aside>
        </div>
      )
      }

      {/* ========================================================================= */}
      {/* 3. 對局結算彈窗 (Game Over Modal)                                         */}
      {/* ========================================================================= */}
      {
        gameState === 'game_over' && (
          <div className="tutorial-overlay" style={{ zIndex: 1200 }}>
            <div
              className="tutorial-box"
              style={{
                width: '90%',
                maxWidth: '480px',
                textAlign: 'center',
                border: `3px solid ${winner === 'player' ? '#fbbf24' : winner === 'draw' ? '#94a3b8' : '#ef4444'}`
              }}
            >
              <h2
                style={{
                  fontSize: '22px',
                  color: winner === 'player' ? '#fbbf24' : winner === 'draw' ? '#94a3b8' : '#ef4444',
                  margin: '0 0 10px 0',
                  letterSpacing: '1px'
                }}
              >
                {winner === 'player' ? '[ 大捷 · 榮耀凱旋 ]' : winner === 'draw' ? '[ 勢均力敵 · 平局 ]' : '[ 惜敗 · 陣線瓦解 ]'}
              </h2>

              <div style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: '1.6', marginBottom: '16px' }}>
                {pendingResult?.winReasonText || (winner === 'player' ? '成功擊潰敵軍大營！' : '部隊防線力竭失守。')}
              </div>

              {/* 軍餉獎勵 */}
              {earnedGold && (
                <div
                  style={{
                    background: 'rgba(251, 191, 36, 0.1)',
                    border: '1px solid #fbbf24',
                    padding: '8px',
                    marginBottom: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <PixelCoinIcon size={16} />
                  <span style={{ color: '#fbbf24', fontSize: '13px', fontWeight: 'bold' }}>
                    獲取軍餉: +{earnedGold.amount} G ({earnedGold.reason})
                  </span>
                </div>
              )}

              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  className="btn"
                  style={{ flex: 1, padding: '10px', fontSize: '13px', background: '#0f766e' }}
                  onClick={startNewGame}
                >
                  [ 再戰一局 ]
                </button>
                <button
                  className="btn"
                  style={{ flex: 1, padding: '10px', fontSize: '13px', background: '#334155' }}
                  onClick={() => setGameState('idle')}
                >
                  [ 返回大廳 ]
                </button>
              </div>
            </div>
          </div>
        )
      }

      {/* ========================================================================= */}
      {/* 4. 戰術指南彈窗 (Tutorial Modal)                                          */}
      {/* ========================================================================= */}
      {
        showTutorial && (
          <div className="tutorial-overlay" style={{ zIndex: 1200 }} onClick={() => setShowTutorial(false)}>
            <div className="tutorial-box" onClick={e => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <h2 style={{ color: '#ffcc00', margin: 0, fontSize: '16px' }}>{TUTORIAL_PAGES[tutorialStep].title}</h2>
                <span style={{ fontSize: '12px', color: '#64748b' }}>{tutorialStep + 1} / {TUTORIAL_PAGES.length}</span>
              </div>
              <div style={{ minHeight: '120px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '15px 0' }}>
                {TUTORIAL_PAGES[tutorialStep].graphic}
              </div>
              <div style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: '1.6', whiteSpace: 'pre-line', marginBottom: '20px' }}>
                {TUTORIAL_PAGES[tutorialStep].text}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <button
                  className="btn"
                  disabled={tutorialStep === 0}
                  onClick={() => setTutorialStep(prev => prev - 1)}
                  style={{ opacity: tutorialStep === 0 ? 0.3 : 1 }}
                >
                  上一步
                </button>
                {tutorialStep < TUTORIAL_PAGES.length - 1 ? (
                  <button className="btn" onClick={() => setTutorialStep(prev => prev + 1)}>
                    下一步
                  </button>
                ) : (
                  <button
                    className="btn"
                    style={{ background: '#00ffcc', color: '#000', fontWeight: 'bold' }}
                    onClick={() => {
                      setShowTutorial(false);
                      setTutorialStep(0);
                      // 搜尋 const startNewGame = () => {
                      const startNewGame = () => {
                        // ...原本建立 session 與 setGameState('playing') 的程式碼...

                        // 檢查是否為第一次遊玩，若是則自動跳出一次新手指南
                        if (!localStorage.getItem('parity_tutorial_seen_v1')) {
                          localStorage.setItem('parity_tutorial_seen_v1', 'true');
                          setTutorialStep(0);
                          setShowTutorial(true);
                        }
                      };
                    }}
                  >
                    開始戰鬥
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      }

      {/* ========================================================================= */}
      {/* 5. 局內暫停與選單彈窗 (Menu Modal)                                        */}
      {/* ========================================================================= */}
      {
        showMenu && (
          <div className="tutorial-overlay" style={{ zIndex: 1200 }} onClick={() => setShowMenu(false)}>
            <div className="tutorial-box" style={{ maxWidth: '340px' }} onClick={e => e.stopPropagation()}>
              <h2 style={{ color: '#ffcc00', margin: '0 0 16px 0', fontSize: '16px', textAlign: 'center' }}>
                [ 戰況選單 MENU ]
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <button
                  className="btn"
                  style={{ padding: '10px', fontSize: '13px' }}
                  onClick={() => {
                    soundManager.playSfx('click');
                    setShowMenu(false);
                    setShowSettings(true);
                  }}
                >
                  [ 系統與音訊設定 ]
                </button>
                <button
                  className="btn"
                  style={{ padding: '10px', fontSize: '13px' }}
                  onClick={() => {
                    soundManager.playSfx('click');
                    setShowMenu(false); // 請對照上方 [戰術百科圖鑑] 關閉選單的 state 名稱
                    setTutorialStep(0);
                    setShowTutorial(true);
                  }}
                >
                  [ 新手規則指南 ]
                </button>
                <button
                  className="btn"
                  style={{ padding: '10px', fontSize: '13px' }}
                  onClick={() => {
                    soundManager.playSfx('click');
                    setShowMenu(false);
                    setShowCompendium(true);
                  }}
                >
                  [ 戰術百科圖鑑 ]
                </button>
                <button
                  className="btn"
                  style={{ padding: '10px', fontSize: '13px', background: '#991b1b' }}
                  onClick={() => {
                    soundManager.playSfx('click');
                    setShowMenu(false);
                    setGameState('idle');
                  }}
                >
                  [ 撤出戰場 ]
                </button>
                <button
                  className="btn"
                  style={{ padding: '8px', fontSize: '12px', background: '#334155' }}
                  onClick={() => setShowMenu(false)}
                >
                  [ 繼續戰鬥 ]
                </button>
              </div>
            </div>
          </div>
        )
      }

      {/* ========================================================================= */}
      {/* 6. 其他模態彈窗 (圖鑑、設定、商城、軍備、雲端大廳)                           */}
      {/* ========================================================================= */}
      {showDiscardModal && session && (
        <div
          onClick={() => setShowDiscardModal(false)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.85)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%', maxWidth: '520px', maxHeight: '80vh', overflowY: 'auto',
              background: '#0f172a', border: '2px solid #fbbf24', padding: '16px', color: '#f8fafc'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <span style={{ color: '#fbbf24', fontWeight: 'bold', fontSize: '14px' }}>[ 逐回合公開棄牌明細 ]</span>
              <button onClick={() => setShowDiscardModal(false)} style={{ padding: '4px 10px', cursor: 'pointer' }}>關閉</button>
            </div>
            {Math.max(session.playerDiscardPile.length, session.enemyDiscardPile.length) === 0 ? (
              <div style={{ color: '#94a3b8', fontSize: '12px', textAlign: 'center', padding: '20px 0' }}>
                目前尚無公開棄牌紀錄（中路 2 選 1 後未出戰的卡牌會顯示於此）。
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {Array.from({ length: Math.max(session.playerDiscardPile.length, session.enemyDiscardPile.length) }).map((_, idx) => {
                  const pCard = session.playerDiscardPile[idx];
                  const eCard = session.enemyDiscardPile[idx];
                  return (
                    <div key={idx} style={{ display: 'grid', gridTemplateColumns: '64px 1fr 1fr', gap: '8px', alignItems: 'center', padding: '8px', background: '#1e293b', border: '1px solid #334155', fontSize: '12px' }}>
                      <span style={{ color: '#38bdf8', fontWeight: 'bold' }}>第 {idx + 1} 回合</span>
                      <div>我方：{pCard ? `${pCard.name} (LV.${pCard.base_level ?? pCard.level})` : '無'}</div>
                      <div>敵方：{eCard ? `${eCard.name} (LV.${eCard.base_level ?? eCard.level})` : '無'}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
      {showCompendium && <CompendiumModal onClose={() => setShowCompendium(false)} />}
      {
        showSettings && (
          <SettingsModal
            onClose={() => setShowSettings(false)}
            onOpenShop={() => setShowShop(true)}
            onOpenDeckBuilder={() => {
              setAllowCustomUpload(true);
              setShowDeckBuilder(true);
            }}
          />
        )
      }
      {
        showShop && (
          <ShopModal
            onClose={() => setShowShop(false)}
            onOpenDeckBuilder={() => setShowDeckBuilder(true)}
          />
        )
      } {
        showDeckBuilder && (
          <DeckBuilderModal
            onClose={() => {
              setShowDeckBuilder(false);
              setAllowCustomUpload(false);
            }}
            allowCustomUpload={allowCustomUpload}
            onOpenShop={() => setShowShop(true)}
          />
        )
      }
      {
        showOnlineLobby && (
          <OnlineLobbyModal
            isOpen={showOnlineLobby}
            initialRoomCode={urlRoomCode}
            onClose={() => {
              setShowOnlineLobby(false);
              setUrlRoomCode('');
            }}
            onStartMatch={(roomCode, isHost) => {
              setOnlineRoomCode(roomCode);
              setIsOnlineHost(isHost);
              setShowOnlineLobby(false);
              setGameState('online_match');
            }}
          />
        )
      }
      {showMatchHistory && (
        <MatchHistoryModal onClose={() => setShowMatchHistory(false)} />
      )}
    </div >
  );
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Delete,
  Download,
  Lightbulb,
  Plus,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BOSS_HERO,
  DEFAULT_WORDS,
  GameMode,
  HEROES,
  HeroConfig,
  SCENES,
  WordItem,
} from './types';
import {
  CardCornerEmblem,
  HeartBadgeIcon,
  HeroCharacterSvg,
  PoofBurstSvg,
  StarIcon,
} from './components/HeroSvgs';
import { SceneBackdrop } from './components/SceneBackdrop';
import {
  ChooseHeroBanner,
  VineSpellBoard,
  WoodenTimerPlaque,
} from './components/WoodenFrames';
import {
  DashedPuzzleSlot,
  JigsawPuzzlePiece,
  LockedArticleTile,
  PUZZLE_THEMES,
} from './components/PuzzlePieces';
import {
  buildDistractorLetters,
  buildDistractorSyllables,
  parseBossLetters,
  parseSyllableWord,
} from './utils/syllables';
import {
  playBackspace,
  playBotWarning,
  playClashParry,
  playClick,
  playHint,
  playLetterPop,
  playPoofHit,
  playSuperHit,
  playVictory,
  playWrongBoing,
  setMuted,
  speakWord,
} from './utils/sound';

const CHOICE_STYLES = [
  { bg: 'linear-gradient(180deg, #FFE878 0%, #F7BC31 100%)', shadow: '#C48112' },
  { bg: 'linear-gradient(180deg, #FF9DBD 0%, #F06292 100%)', shadow: '#B53864' },
  { bg: 'linear-gradient(180deg, #87D8FF 0%, #42A8F2 100%)', shadow: '#1E70B8' },
];

function enrichWord(item: WordItem): WordItem {
  const clean = item.word.trim().toLowerCase().replace(/-/g, '');
  const matched = DEFAULT_WORDS.find((d) => d.word.toLowerCase() === clean);
  return {
    word: item.word.trim(),
    emoji: (item.emoji || matched?.emoji || '⭐').trim(),
    meaning: item.meaning !== undefined ? item.meaning : matched?.meaning,
    syllables: item.syllables || (item.word.includes('-') ? undefined : matched?.syllables),
  };
}

function loadInitialWords(): WordItem[] {
  if (typeof window === 'undefined') return [...DEFAULT_WORDS];
  const params = new URLSearchParams(window.location.search);
  const encoded = params.get('w');
  if (encoded) {
    try {
      const json = decodeURIComponent(escape(atob(encoded)));
      const parsed = JSON.parse(json);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .slice(0, 15)
          .filter((x) => x && typeof x.word === 'string' && x.word.trim())
          .map((x) => enrichWord(x));
      }
    } catch {
      try {
        const parsed = JSON.parse(decodeURIComponent(atob(encoded)));
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.slice(0, 15).map((x: WordItem) => enrichWord(x));
        }
      } catch {
        // Fallback
      }
    }
  }
  const saved = window.localStorage.getItem('g2_battle_words');
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.slice(0, 15).map((x: WordItem) => enrichWord(x));
      }
    } catch {
      // Fallback
    }
  }
  return [...DEFAULT_WORDS];
}

function shuffleWordDeck(list: WordItem[]): WordItem[] {
  const arr = [...(list.length > 0 ? list : DEFAULT_WORDS)];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface SyllableTile {
  id: number;
  text: string;
  used: boolean;
  themeIdx: number;
}

interface BossLetterTile {
  id: number;
  ch: string;
  used: boolean;
  themeIdx: number;
}

type FighterAnim = 'idle' | 'dash' | 'hit' | 'clash';

export default function App() {
  const [screen, setScreen] = useState<'lobby' | 'battle'>('lobby');
  const [selectedHero, setSelectedHero] = useState<HeroConfig>(HEROES[0]);
  const [botHero, setBotHero] = useState<HeroConfig>(HEROES[1]);
  const [sceneIdx, setSceneIdx] = useState(0);
  const [gameMode, setGameMode] = useState<GameMode>('spell');
  const [words, setWords] = useState<WordItem[]>(() => loadInitialWords());
  const [muted, setMutedState] = useState(false);

  // Battle state
  const [round, setRound] = useState(1);
  const [p1Hp, setP1Hp] = useState(100);
  const [botHp, setBotHp] = useState(100);
  const [botMaxHp, setBotMaxHp] = useState(100);
  const [p1Combo, setP1Combo] = useState(0);
  const [botCharge, setBotCharge] = useState(0);
  const [timeLeft, setTimeLeft] = useState(60);
  const [battleOver, setBattleOver] = useState<'win' | 'lose' | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [totalRoundWords, setTotalRoundWords] = useState(words.length || DEFAULT_WORDS.length);
  const [clashCount, setClashCount] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);

  // Syllable puzzle & Boss full-word spelling question state
  const [currentItem, setCurrentItem] = useState<WordItem>(words[0] || DEFAULT_WORDS[0]);
  const [placedSyllables, setPlacedSyllables] = useState<
    { text: string; tileId: number | null; themeIdx: number }[]
  >([]);
  const [syllablePool, setSyllablePool] = useState<SyllableTile[]>([]);
  const [bossTyped, setBossTyped] = useState<
    { ch: string; tileId: number | null; themeIdx: number }[]
  >([]);
  const [bossLetterPool, setBossLetterPool] = useState<BossLetterTile[]>([]);
  const [listenOptions, setListenOptions] = useState<WordItem[]>([]);

  // Combat FX state
  const [p1Anim, setP1Anim] = useState<FighterAnim>('idle');
  const [botAnim, setBotAnim] = useState<FighterAnim>('idle');
  const [stageShake, setStageShake] = useState<'none' | 'light' | 'heavy'>('none');
  const [poofFx, setPoofFx] = useState<{
    label: string;
    variant: 'normal' | 'super' | 'clash';
  } | null>(null);
  const [projectile, setProjectile] = useState<{
    dir: 'right' | 'left';
    icon: string;
    superSize?: boolean;
  } | null>(null);
  const [moveCallout, setMoveCallout] = useState<{
    text: string;
    tone: 'gold' | 'blue' | 'pink';
  } | null>(null);
  const [damagePopup, setDamagePopup] = useState<{ side: 'p1' | 'bot'; text: string } | null>(null);
  const [boardShake, setBoardShake] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);

  // Word Editor Modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [wordDraft, setWordDraft] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [copiedBanner, setCopiedBanner] = useState(false);

  const wordDeckRef = useRef<WordItem[]>([]);
  const botWarnedRef = useRef(false);
  const botChargeRef = useRef(0);
  const currentScene = SCENES[sceneIdx];

  const parsedCurrent = useMemo(() => parseSyllableWord(currentItem), [currentItem]);
  const parsedBoss = useMemo(() => parseBossLetters(currentItem), [currentItem]);
  const isBossStage = gameMode === 'boss';
  const bossEnraged = isBossStage && botHp > 0 && botHp <= Math.floor(botMaxHp / 2);

  useEffect(() => {
    botChargeRef.current = botCharge;
  }, [botCharge]);

  const toggleMute = () => {
    const next = !muted;
    setMutedState(next);
    setMuted(next);
  };

  const setupQuestionForItem = useCallback(
    (nextItem: WordItem, wordList: WordItem[], mode: GameMode) => {
      const list = wordList.length > 0 ? wordList : DEFAULT_WORDS;
      const parsed = parseSyllableWord(nextItem);
      setCurrentItem(nextItem);
      speakWord(parsed.cleanWord);

      if (mode === 'spell') {
        const distractors = buildDistractorSyllables(parsed.syllables, 2);
        const shuffled = [...parsed.syllables, ...distractors].sort(() => Math.random() - 0.5);
        setSyllablePool(
          shuffled.map((text, idx) => ({
            id: idx,
            text,
            used: false,
            themeIdx: idx % PUZZLE_THEMES.length,
          }))
        );
        setPlacedSyllables([]);
      } else if (mode === 'boss') {
        const bossData = parseBossLetters(nextItem);
        const extraCount = bossData.letters.length <= 8 ? 3 : bossData.letters.length <= 12 ? 2 : 1;
        const distractors = buildDistractorLetters(bossData.letters, extraCount);
        const shuffled = [...bossData.letters, ...distractors].sort(() => Math.random() - 0.5);
        setBossLetterPool(
          shuffled.map((ch, idx) => ({
            id: idx,
            ch,
            used: false,
            themeIdx: idx % PUZZLE_THEMES.length,
          }))
        );
        setBossTyped([]);
      } else {
        const shuffled = [...list].sort(() => Math.random() - 0.5);
        const picked = shuffled.slice(0, Math.min(3, list.length));
        if (!picked.some((w) => w.word === nextItem.word)) {
          picked[0] = nextItem;
        }
        setListenOptions(picked.sort(() => Math.random() - 0.5));
      }
    },
    []
  );

  const loadDeckHead = useCallback(
    (wordList: WordItem[], mode: GameMode) => {
      if (wordDeckRef.current.length === 0) {
        wordDeckRef.current = shuffleWordDeck(wordList);
      }
      const nextItem = wordDeckRef.current[0];
      setupQuestionForItem(nextItem, wordList, mode);
    },
    [setupQuestionForItem]
  );

  const startBattle = useCallback(
    (nextRound = 1, overrideMode?: GameMode, overrideWords?: WordItem[]) => {
      playClick();
      const activeMode = overrideMode || gameMode;
      const activeWords = overrideWords && overrideWords.length > 0 ? overrideWords : words;
      if (overrideMode && overrideMode !== gameMode) {
        setGameMode(overrideMode);
      }
      const deck = shuffleWordDeck(activeWords);
      wordDeckRef.current = deck;
      const wordCount = deck.length;
      const bossActive = activeMode === 'boss';
      const scaledMaxHp = wordCount * (bossActive ? 35 : 25);
      const scaledTime = bossActive
        ? Math.max(120, wordCount * 25)
        : Math.max(90, wordCount * 18);

      if (bossActive) {
        setBotHero(BOSS_HERO);
      } else {
        const others = HEROES.filter((h) => h.id !== selectedHero.id);
        const chosenBot = others[Math.floor(Math.random() * others.length)];
        setBotHero(chosenBot);
      }
      setBotMaxHp(scaledMaxHp);
      setBotHp(scaledMaxHp);
      setTimeLeft(scaledTime);
      setTotalRoundWords(wordCount);
      setRound(nextRound);
      setP1Hp(100);
      setP1Combo(0);
      setBotCharge(0);
      botChargeRef.current = 0;
      botWarnedRef.current = false;
      setBattleOver(null);
      setCorrectCount(0);
      setClashCount(0);
      setBestStreak(0);
      setPoofFx(null);
      setProjectile(null);
      setMoveCallout(null);
      setDamagePopup(null);
      setStageShake('none');
      setIsAnimating(false);
      setScreen('battle');
      setupQuestionForItem(deck[0], activeWords, activeMode);
    },
    [selectedHero, words, gameMode, setupQuestionForItem]
  );

  // Countdown Timer
  useEffect(() => {
    if (screen !== 'battle' || battleOver || editorOpen) return;
    const id = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [screen, battleOver, editorOpen]);

  // Evaluate timeout
  useEffect(() => {
    if (screen === 'battle' && timeLeft === 0 && !battleOver) {
      const p1Ratio = p1Hp / 100;
      const botRatio = botHp / Math.max(1, botMaxHp);
      const won = !isBossStage && p1Ratio >= botRatio;
      setBattleOver(won ? 'win' : 'lose');
      if (won) playVictory();
    }
  }, [screen, timeLeft, battleOver, p1Hp, botHp, botMaxHp, isBossStage]);

  // Live Real-Time Bot Attack Loop
  const triggerBotLiveStrike = useCallback(() => {
    if (battleOver) return;
    playWrongBoing();
    const dmg = isBossStage ? (bossEnraged ? 10 : 8) : 6 + Math.floor(botHero.pwr / 2);
    setBotCharge(0);
    botChargeRef.current = 0;
    botWarnedRef.current = false;

    setBotAnim('dash');
    setP1Anim('hit');
    setStageShake(isBossStage ? 'heavy' : 'light');
    setProjectile({ dir: 'left', icon: botHero.attackIcon, superSize: isBossStage });
    setPoofFx({ label: isBossStage ? 'ROAR!' : 'POW!', variant: isBossStage ? 'super' : 'normal' });
    setMoveCallout({
      text: `${botHero.name}: ${bossEnraged ? botHero.moves[2] : botHero.moves[0]}`,
      tone: 'pink',
    });
    setDamagePopup({ side: 'p1', text: `-${dmg} HP` });

    setP1Hp((prev) => {
      const next = Math.max(0, prev - dmg);
      if (next <= 0) {
        window.setTimeout(() => setBattleOver('lose'), 420);
      }
      return next;
    });

    window.setTimeout(() => {
      setBotAnim('idle');
      setP1Anim('idle');
      setStageShake('none');
      setProjectile(null);
      setPoofFx(null);
      setMoveCallout(null);
      setDamagePopup(null);
    }, 620);
  }, [battleOver, botHero, isBossStage, bossEnraged]);

  useEffect(() => {
    if (screen !== 'battle' || battleOver || editorOpen) return;
    const tickMs = 150;
    const stepPerTick =
      gameMode === 'boss' ? (bossEnraged ? 1.35 : 1.05) : gameMode === 'spell' ? 1.85 : 2.55;
    const id = window.setInterval(() => {
      if (isAnimating) return;
      setBotCharge((prev) => {
        const next = prev + stepPerTick;
        if (next >= 76 && !botWarnedRef.current) {
          botWarnedRef.current = true;
          playBotWarning();
        }
        if (next >= 100) {
          window.setTimeout(() => triggerBotLiveStrike(), 0);
          return 0;
        }
        return next;
      });
    }, tickMs);
    return () => window.clearInterval(id);
  }, [screen, battleOver, editorOpen, gameMode, bossEnraged, isAnimating, triggerBotLiveStrike]);

  // Correct Answer -> Escalating Moves / Clash Parry! (Guaranteed full-deck completion)
  const handleCorrectAnswer = useCallback(() => {
    if (isAnimating || battleOver) return;
    setIsAnimating(true);

    // Pop the completed word from the front of the deck
    const remainingDeck = wordDeckRef.current.slice(1);
    wordDeckRef.current = remainingDeck;
    const wordsRemaining = remainingDeck.length;

    const isClash = botChargeRef.current >= 76;
    const nextCombo = p1Combo + 1;
    const tier = Math.min(3, nextCombo);
    const isSuper = nextCombo >= 3;
    const isFinalWord = wordsRemaining === 0;

    let totalDmg: number;
    let nextBotHp: number;
    if (isFinalWord) {
      totalDmg = Math.max(1, botHp);
      nextBotHp = 0;
    } else {
      const avgChunk = Math.round(botHp / (wordsRemaining + 1));
      const comboBonus = nextCombo === 2 ? 3 : isSuper ? 6 : 0;
      const clashBonus = isClash ? 4 : 0;
      const minHpToKeep = wordsRemaining * (isBossStage ? 14 : 10);
      const maxAllowedDmg = Math.max(8, botHp - minHpToKeep);
      totalDmg = Math.min(maxAllowedDmg, Math.max(10, avgChunk + comboBonus + clashBonus));
      nextBotHp = Math.max(minHpToKeep, botHp - totalDmg);
    }

    setCorrectCount((c) => c + 1);
    setBestStreak((b) => Math.max(b, nextCombo));
    setP1Combo(nextCombo);

    if (isClash) {
      playClashParry();
      setClashCount((c) => c + 1);
      setBotCharge(0);
      botChargeRef.current = 0;
      botWarnedRef.current = false;
      setP1Anim('clash');
      setBotAnim('clash');
      setStageShake('heavy');
      setPoofFx({ label: isFinalWord ? 'K.O. CLASH!' : 'CLASH!', variant: 'clash' });
      setMoveCallout({ text: `🛡️ PARRY COUNTER! ${selectedHero.moves[tier - 1]}`, tone: 'blue' });
    } else if (isSuper || isFinalWord) {
      playSuperHit();
      setBotCharge((prev) => Math.max(0, prev - 45));
      botWarnedRef.current = false;
      setP1Anim('dash');
      setBotAnim('hit');
      setStageShake('heavy');
      setProjectile({ dir: 'right', icon: selectedHero.attackIcon, superSize: true });
      setPoofFx({ label: isFinalWord ? 'FINAL K.O.!' : 'SUPER POOF!', variant: 'super' });
      setMoveCallout({ text: `🔥 ${selectedHero.name}: ${selectedHero.moves[2]}`, tone: 'gold' });
    } else {
      playPoofHit();
      setBotCharge((prev) => Math.max(0, prev - 28));
      if (botChargeRef.current - 28 < 76) botWarnedRef.current = false;
      setP1Anim('dash');
      setBotAnim('hit');
      setStageShake(nextCombo >= 2 ? 'light' : 'none');
      setProjectile({ dir: 'right', icon: selectedHero.attackIcon });
      setPoofFx({ label: nextCombo === 2 ? 'BOOM!' : 'POOF!', variant: 'normal' });
      setMoveCallout({
        text: `${selectedHero.name}: ${selectedHero.moves[tier - 1]}`,
        tone: 'gold',
      });
    }

    setDamagePopup({
      side: 'bot',
      text: `-${totalDmg} HP${isFinalWord ? ' K.O.!' : isSuper ? '!' : ''}`,
    });
    setBotHp(nextBotHp);

    window.setTimeout(() => {
      setP1Anim('idle');
      setBotAnim('idle');
      setStageShake('none');
      setProjectile(null);
      setPoofFx(null);
      setMoveCallout(null);
      setDamagePopup(null);
      setIsAnimating(false);
      if (isFinalWord || nextBotHp <= 0) {
        setBattleOver('win');
        playVictory();
      } else {
        loadDeckHead(words, gameMode);
      }
    }, isSuper || isClash || isFinalWord ? 760 : 640);
  }, [isAnimating, battleOver, p1Combo, selectedHero, botHp, isBossStage, words, gameMode, loadDeckHead]);

  const handleWrongAnswer = useCallback(
    (advanceQuestion: boolean) => {
      if (isAnimating || battleOver) return;
      setIsAnimating(true);
      playWrongBoing();

      const dmg = 10;
      const nextP1Hp = Math.max(0, p1Hp - dmg);
      setP1Combo(0);

      setBoardShake(true);
      setBotAnim('dash');
      setP1Anim('hit');
      setStageShake('light');
      setProjectile({ dir: 'left', icon: botHero.attackIcon });
      setPoofFx({ label: 'OOPS!', variant: 'normal' });
      setDamagePopup({ side: 'p1', text: `-${dmg} HP` });
      setP1Hp(nextP1Hp);

      window.setTimeout(() => {
        setBoardShake(false);
        setBotAnim('idle');
        setP1Anim('idle');
        setStageShake('none');
        setProjectile(null);
        setPoofFx(null);
        setDamagePopup(null);
        setIsAnimating(false);
        if (nextP1Hp <= 0) {
          setBattleOver('lose');
        } else if (advanceQuestion) {
          // Move missed Listen word to the back of the deck so the player still masters every word
          if (wordDeckRef.current.length > 1) {
            const [missed, ...rest] = wordDeckRef.current;
            wordDeckRef.current = [...rest, missed];
          }
          loadDeckHead(words, gameMode);
        } else if (gameMode === 'boss') {
          setBossTyped([]);
          setBossLetterPool((pool) => pool.map((t) => ({ ...t, used: false })));
          speakWord(parsedBoss.cleanWord);
        } else {
          setPlacedSyllables([]);
          setSyllablePool((pool) => pool.map((t) => ({ ...t, used: false })));
          speakWord(parsedCurrent.cleanWord);
        }
      }, 600);
    },
    [
      isAnimating,
      battleOver,
      p1Hp,
      botHero.attackIcon,
      words,
      gameMode,
      loadDeckHead,
      parsedBoss.cleanWord,
      parsedCurrent.cleanWord,
    ]
  );

  const pickSyllable = useCallback(
    (tile: SyllableTile) => {
      if (isAnimating || battleOver || tile.used) return;
      if (placedSyllables.length >= parsedCurrent.syllables.length) return;
      playLetterPop(placedSyllables.length * 2);
      setSyllablePool((prev) => prev.map((t) => (t.id === tile.id ? { ...t, used: true } : t)));
      setPlacedSyllables((prev) => [
        ...prev,
        { text: tile.text, tileId: tile.id, themeIdx: tile.themeIdx },
      ]);
    },
    [isAnimating, battleOver, placedSyllables.length, parsedCurrent.syllables.length]
  );

  const handleBackspace = useCallback(() => {
    if (isAnimating || battleOver || placedSyllables.length === 0) return;
    playBackspace();
    const last = placedSyllables[placedSyllables.length - 1];
    setPlacedSyllables((prev) => prev.slice(0, -1));
    if (last.tileId !== null) {
      setSyllablePool((prev) =>
        prev.map((t) => (t.id === last.tileId ? { ...t, used: false } : t))
      );
    }
  }, [isAnimating, battleOver, placedSyllables]);

  const handleRemoveSlot = (slotIdx: number) => {
    if (isAnimating || battleOver || slotIdx >= placedSyllables.length) return;
    playBackspace();
    const target = placedSyllables[slotIdx];
    setPlacedSyllables((prev) => prev.filter((_, i) => i !== slotIdx));
    if (target.tileId !== null) {
      setSyllablePool((prev) =>
        prev.map((t) => (t.id === target.tileId ? { ...t, used: false } : t))
      );
    }
  };

  const handleHint = useCallback(() => {
    if (isAnimating || battleOver) return;
    const idx = placedSyllables.length;
    if (idx >= parsedCurrent.syllables.length) return;
    const needed = parsedCurrent.syllables[idx];
    const matchingTile = syllablePool.find((t) => !t.used && t.text === needed);
    playHint();
    if (matchingTile) {
      setSyllablePool((prev) =>
        prev.map((t) => (t.id === matchingTile.id ? { ...t, used: true } : t))
      );
      setPlacedSyllables((prev) => [
        ...prev,
        { text: needed, tileId: matchingTile.id, themeIdx: matchingTile.themeIdx },
      ]);
    } else {
      setPlacedSyllables((prev) => [
        ...prev,
        { text: needed, tileId: null, themeIdx: idx % PUZZLE_THEMES.length },
      ]);
    }
  }, [isAnimating, battleOver, placedSyllables.length, parsedCurrent.syllables, syllablePool]);

  const handleCheckWord = useCallback(() => {
    if (isAnimating || battleOver || placedSyllables.length === 0) return;
    const guess = placedSyllables.map((e) => e.text).join('').toLowerCase();
    const target = parsedCurrent.syllables.join('').toLowerCase();
    if (guess === target) {
      handleCorrectAnswer();
    } else {
      handleWrongAnswer(false);
    }
  }, [isAnimating, battleOver, placedSyllables, parsedCurrent.syllables, handleCorrectAnswer, handleWrongAnswer]);

  // Boss Stage letter-by-letter spelling handlers
  const pickBossLetter = useCallback(
    (tile: BossLetterTile) => {
      if (isAnimating || battleOver || tile.used) return;
      if (bossTyped.length >= parsedBoss.letters.length) return;
      playLetterPop(bossTyped.length);
      setBossLetterPool((prev) => prev.map((t) => (t.id === tile.id ? { ...t, used: true } : t)));
      setBossTyped((prev) => [...prev, { ch: tile.ch, tileId: tile.id, themeIdx: tile.themeIdx }]);
    },
    [isAnimating, battleOver, bossTyped.length, parsedBoss.letters.length]
  );

  const handleBossBackspace = useCallback(() => {
    if (isAnimating || battleOver || bossTyped.length === 0) return;
    playBackspace();
    const last = bossTyped[bossTyped.length - 1];
    setBossTyped((prev) => prev.slice(0, -1));
    if (last.tileId !== null) {
      setBossLetterPool((prev) =>
        prev.map((t) => (t.id === last.tileId ? { ...t, used: false } : t))
      );
    }
  }, [isAnimating, battleOver, bossTyped]);

  const handleBossRemoveSlot = (slotIdx: number) => {
    if (isAnimating || battleOver || slotIdx >= bossTyped.length) return;
    playBackspace();
    const target = bossTyped[slotIdx];
    setBossTyped((prev) => prev.filter((_, i) => i !== slotIdx));
    if (target.tileId !== null) {
      setBossLetterPool((prev) =>
        prev.map((t) => (t.id === target.tileId ? { ...t, used: false } : t))
      );
    }
  };

  const handleBossHint = useCallback(() => {
    if (isAnimating || battleOver) return;
    const idx = bossTyped.length;
    if (idx >= parsedBoss.letters.length) return;
    const needed = parsedBoss.letters[idx];
    const matching = bossLetterPool.find((t) => !t.used && t.ch === needed);
    playHint();
    if (matching) {
      setBossLetterPool((prev) =>
        prev.map((t) => (t.id === matching.id ? { ...t, used: true } : t))
      );
      setBossTyped((prev) => [
        ...prev,
        { ch: needed, tileId: matching.id, themeIdx: matching.themeIdx },
      ]);
    } else {
      setBossTyped((prev) => [
        ...prev,
        { ch: needed, tileId: null, themeIdx: idx % PUZZLE_THEMES.length },
      ]);
    }
  }, [isAnimating, battleOver, bossTyped.length, parsedBoss.letters, bossLetterPool]);

  const handleBossCheck = useCallback(() => {
    if (isAnimating || battleOver || bossTyped.length === 0) return;
    const guess = bossTyped.map((e) => e.ch).join('').toLowerCase();
    const target = parsedBoss.letters.join('').toLowerCase();
    if (guess === target) {
      handleCorrectAnswer();
    } else {
      handleWrongAnswer(false);
    }
  }, [isAnimating, battleOver, bossTyped, parsedBoss.letters, handleCorrectAnswer, handleWrongAnswer]);

  // Keyboard shortcuts (Syllables + Boss letter typing)
  useEffect(() => {
    if (screen !== 'battle' || editorOpen || battleOver) return;
    if (gameMode !== 'spell' && gameMode !== 'boss') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Backspace') {
        e.preventDefault();
        if (gameMode === 'boss') handleBossBackspace();
        else handleBackspace();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (gameMode === 'boss') handleBossCheck();
        else handleCheckWord();
      } else if (gameMode === 'boss' && /^[a-zA-Z]$/.test(e.key)) {
        const ch = e.key.toLowerCase();
        const avail = bossLetterPool.find((t) => !t.used && t.ch === ch);
        if (avail) pickBossLetter(avail);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    screen,
    gameMode,
    editorOpen,
    battleOver,
    handleBackspace,
    handleCheckWord,
    handleBossBackspace,
    handleBossCheck,
    bossLetterPool,
    pickBossLetter,
  ]);

  const switchMode = (nextMode: GameMode) => {
    playClick();
    if (screen === 'battle') {
      if (nextMode === 'boss' || gameMode === 'boss') {
        startBattle(1, nextMode);
      } else {
        setGameMode(nextMode);
        if (!battleOver) {
          setupQuestionForItem(currentItem, words, nextMode);
        }
      }
    } else {
      setGameMode(nextMode);
    }
  };

  const cycleScene = () => {
    playClick();
    setSceneIdx((prev) => (prev + 1) % SCENES.length);
  };

  const openEditor = () => {
    playClick();
    setWordDraft(
      words
        .map((w) =>
          w.meaning ? `${w.word} | ${w.emoji || '⭐'} | ${w.meaning}` : `${w.word} | ${w.emoji || '⭐'}`
        )
        .join('\n')
    );
    setShareUrl('');
    setCopiedBanner(false);
    setEditorOpen(true);
  };

  const parseDraftWords = (raw: string): WordItem[] => {
    return raw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 15)
      .map((line) => {
        const [wPart, ePart, mPart] = line.split('|');
        const wordStr = (wPart || '').trim();
        const emojiStr = (ePart || '').trim();
        const meaningStr = mPart !== undefined ? mPart.trim() : undefined;
        return enrichWord({
          word: wordStr,
          emoji: emojiStr || '⭐',
          meaning: meaningStr,
        });
      })
      .filter((item) => item.word.length > 0);
  };

  const saveWords = (closeAfter = true): WordItem[] => {
    const parsed = parseDraftWords(wordDraft);
    if (parsed.length === 0) return words;
    setWords(parsed);
    window.localStorage.setItem('g2_battle_words', JSON.stringify(parsed));
    if (closeAfter) setEditorOpen(false);
    if (screen === 'battle') {
      startBattle(round, gameMode, parsed);
    }
    return parsed;
  };

  const copyShareLink = () => {
    const saved = saveWords(false);
    const json = JSON.stringify(saved);
    const b64 = btoa(unescape(encodeURIComponent(json)));
    const url = `${window.location.origin}${window.location.pathname}?w=${encodeURIComponent(b64)}`;
    setShareUrl(url);
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedBanner(true);
    playClick();
    window.setTimeout(() => setCopiedBanner(false), 2400);
  };

  const resetDefaultWords = () => {
    playClick();
    setWordDraft(
      DEFAULT_WORDS.map((w) => `${w.word} | ${w.emoji} | ${w.meaning || ''}`).join('\n')
    );
  };

  const downloadStandaloneHtml = () => {
    playClick();
    const link = document.createElement('a');
    link.href = './hero-word-battle.html';
    link.download = 'hero-word-battle-grade2.html';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const draftCount = useMemo(() => parseDraftWords(wordDraft).length, [wordDraft]);
  const botWarning = botCharge >= 76 && !battleOver;

  return (
    <div className="relative min-h-screen w-full flex flex-col justify-between overflow-x-hidden">
      <SceneBackdrop scene={currentScene.id} />

      <div className="relative z-10 w-full max-w-[1140px] mx-auto px-3 sm:px-6 py-3 sm:py-4 flex-1 flex flex-col">
        {/* Top Utility Row */}
        <header className="flex items-center justify-between gap-2 mb-1 sm:mb-2">
          <div className="flex items-center gap-2">
            {screen === 'battle' ? (
              <button
                type="button"
                onClick={() => {
                  playClick();
                  setScreen('lobby');
                }}
                aria-label="Back to hero selection"
                title="Choose Hero"
                className="w-11 h-11 rounded-full border-[3px] border-[#5A3418] flex items-center justify-center text-white transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer"
                style={{
                  background: 'linear-gradient(180deg, #9EE5FF 0%, #55BBE8 100%)',
                  boxShadow: '0 4px 0 #3C7C9E',
                }}
              >
                <ArrowLeft className="w-5 h-5 stroke-[3]" />
              </button>
            ) : (
              <button
                type="button"
                onClick={cycleScene}
                title="Switch Scene"
                className="h-11 px-3.5 rounded-full border-[3px] border-[#5A3418] flex items-center gap-1.5 font-bold text-sm text-[#4A2E1B] transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer whitespace-nowrap"
                style={{
                  background: 'linear-gradient(180deg, #B5EEFF 0%, #7CD2F5 100%)',
                  boxShadow: '0 4px 0 #3E82A3',
                }}
              >
                <span className="text-base">{currentScene.emoji}</span>
                <span className="hidden sm:inline">{currentScene.name}</span>
              </button>
            )}

            {screen === 'battle' && (
              <button
                type="button"
                onClick={cycleScene}
                className="h-10 px-3 rounded-full border-[3px] border-[#5A3418] flex items-center gap-1.5 font-bold text-xs sm:text-sm text-[#4A2E1B] transition-transform hover:scale-105 cursor-pointer whitespace-nowrap"
                style={{
                  background: 'linear-gradient(180deg, #FFFDF7 0%, #FFECC4 100%)',
                  boxShadow: '0 3px 0 #5A3418',
                }}
              >
                <span>{currentScene.emoji}</span>
                <span className="hidden md:inline">{currentScene.name}</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
              className="w-10 h-10 rounded-full border-[3px] border-[#5A3418] flex items-center justify-center text-[#5A3418] transition-transform hover:scale-105 cursor-pointer"
              style={{
                background: 'linear-gradient(180deg, #FFFDF7 0%, #FFE9BA 100%)',
                boxShadow: '0 3px 0 #5A3418',
              }}
            >
              {muted ? <VolumeX className="w-4 h-4 stroke-[2.8]" /> : <Volume2 className="w-4 h-4 stroke-[2.8]" />}
            </button>
          </div>

          {screen === 'battle' && (
            <div className="hidden sm:flex items-center gap-1.5 p-1 rounded-full bg-[#FFFDF7]/85 border-[3px] border-[#5A3418] shadow-[0_3px_0_#5A3418]">
              <button
                type="button"
                onClick={() => switchMode('spell')}
                className={`px-3 py-1 rounded-full text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                  gameMode === 'spell'
                    ? 'bg-[#FFD84D] text-[#4A2E1B] border-2 border-[#5A3418]'
                    : 'text-[#6E4B2E] hover:bg-[#FFF0CC]'
                }`}
              >
                🧩 音節拼字
              </button>
              <button
                type="button"
                onClick={() => switchMode('listen')}
                className={`px-3 py-1 rounded-full text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                  gameMode === 'listen'
                    ? 'bg-[#FFD84D] text-[#4A2E1B] border-2 border-[#5A3418]'
                    : 'text-[#6E4B2E] hover:bg-[#FFF0CC]'
                }`}
              >
                🖼️ 看圖聽音
              </button>
              <button
                type="button"
                onClick={() => switchMode('boss')}
                className={`px-3 py-1 rounded-full text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                  gameMode === 'boss'
                    ? 'bg-gradient-to-b from-[#D58CFF] to-[#9333EA] text-white border-2 border-[#4C1D95]'
                    : 'text-[#6D28D9] hover:bg-[#F3E8FF]'
                }`}
              >
                👑 魔王拼單字
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={openEditor}
            className="relative h-11 pl-2 pr-2.5 rounded-full border-[3px] border-[#8A5416] flex items-center gap-2 transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer whitespace-nowrap"
            style={{
              background: 'linear-gradient(180deg, #FFFDF7 0%, #FFEAB3 100%)',
              boxShadow: '0 4px 0 #8A5416',
            }}
          >
            <span
              className="w-8 h-8 rounded-full border-[2.5px] border-[#7A440C] flex items-center justify-center text-base font-black text-[#7A440C]"
              style={{ background: 'linear-gradient(180deg, #FFE86E 0%, #F5B027 100%)' }}
            >
              🪙
            </span>
            <span className="font-extrabold text-sm text-[#5A3418] tabular-nums">
              {words.length} Words
            </span>
            <span
              className="w-6 h-6 rounded-full border-2 border-[#8A5416] flex items-center justify-center text-[#5A3418]"
              style={{ background: 'linear-gradient(180deg, #FFE47A 0%, #F4AE2C 100%)' }}
            >
              <Plus className="w-3.5 h-3.5 stroke-[3.2]" />
            </span>
          </button>
        </header>

        {/* ================= LOBBY SCREEN (IMAGE 1) ================= */}
        {screen === 'lobby' && (
          <main className="flex-1 flex flex-col items-center justify-between py-1">
            <ChooseHeroBanner />

            <div className="flex flex-wrap items-center justify-center gap-2.5 mb-4 sm:mb-5">
              <button
                type="button"
                onClick={() => switchMode('spell')}
                className={`px-4 sm:px-5 py-2 rounded-2xl border-[3px] border-[#5A3418] font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap ${
                  gameMode === 'spell'
                    ? 'scale-105 text-[#4A2E1B]'
                    : 'bg-[#FFFDF7]/90 text-[#6E4B2E] hover:bg-[#FFF6DE]'
                }`}
                style={
                  gameMode === 'spell'
                    ? {
                        background: 'linear-gradient(180deg, #FFE878 0%, #FFC238 100%)',
                        boxShadow: '0 4px 0 #5A3418',
                      }
                    : { boxShadow: '0 4px 0 rgba(90,52,24,0.35)' }
                }
              >
                🧩 音節拼字對戰
              </button>
              <button
                type="button"
                onClick={() => switchMode('listen')}
                className={`px-4 sm:px-5 py-2 rounded-2xl border-[3px] border-[#5A3418] font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap ${
                  gameMode === 'listen'
                    ? 'scale-105 text-[#4A2E1B]'
                    : 'bg-[#FFFDF7]/90 text-[#6E4B2E] hover:bg-[#FFF6DE]'
                }`}
                style={
                  gameMode === 'listen'
                    ? {
                        background: 'linear-gradient(180deg, #FFE878 0%, #FFC238 100%)',
                        boxShadow: '0 4px 0 #5A3418',
                      }
                    : { boxShadow: '0 4px 0 rgba(90,52,24,0.35)' }
                }
              >
                🖼️ 看圖聽音
              </button>
              <button
                type="button"
                onClick={() => switchMode('boss')}
                className={`px-4 sm:px-5 py-2 rounded-2xl border-[3px] font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap ${
                  gameMode === 'boss'
                    ? 'scale-105 text-white border-[#4C1D95] text-stroke-brown-sm'
                    : 'bg-[#FAF0FF]/95 text-[#6D28D9] border-[#6D28D9] hover:bg-[#F3E0FF]'
                }`}
                style={
                  gameMode === 'boss'
                    ? {
                        background: 'linear-gradient(180deg, #D58CFF 0%, #9333EA 100%)',
                        boxShadow: '0 4px 0 #4C1D95, 0 0 18px rgba(168, 85, 247, 0.5)',
                      }
                    : { boxShadow: '0 4px 0 rgba(76,29,149,0.4)' }
                }
              >
                👑 魔王拼單字
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 w-full max-w-[960px] px-1 my-auto py-3">
              {HEROES.map((hero) => {
                const isSelected = hero.id === selectedHero.id;
                return (
                  <div key={hero.id} className="relative pt-5 pb-6 flex flex-col">
                    {isSelected && (
                      <div
                        className="absolute top-0 left-1/2 -translate-x-1/2 z-20 px-4 py-0.5 rounded-t-xl border-[3px] border-b-0 border-[#A6651A] font-extrabold text-xs tracking-wide text-white text-stroke-brown-sm whitespace-nowrap"
                        style={{
                          background: 'linear-gradient(90deg, #FFD366 0%, #FFA3A8 100%)',
                        }}
                      >
                        PLAYER 1
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedHero(hero);
                        playClick();
                        speakWord(hero.name);
                      }}
                      className={`relative w-full text-left rounded-[22px] p-2 transition-all duration-200 cursor-pointer flex-1 flex flex-col ${
                        isSelected
                          ? 'hero-selected-glow -translate-y-1.5 scale-[1.03]'
                          : 'hero-card-shadow hover:-translate-y-1'
                      }`}
                      style={{
                        background: hero.cardBg,
                        border: `4px solid ${isSelected ? '#E89B1E' : hero.cardBorder}`,
                      }}
                    >
                      <div
                        className="relative rounded-[14px] border-[2.5px] p-2 flex flex-col items-center justify-center overflow-hidden"
                        style={{
                          background: hero.cardInnerBg,
                          borderColor: `${hero.cardBorder}88`,
                        }}
                      >
                        <div className="absolute top-1.5 left-1.5 opacity-90">
                          <CardCornerEmblem type={hero.cornerIcon} />
                        </div>
                        <div className="absolute top-1.5 right-1.5 opacity-90">
                          <CardCornerEmblem type={hero.cornerIcon} />
                        </div>
                        <div className={`my-1 ${isSelected ? 'anim-idle' : ''}`}>
                          <HeroCharacterSvg id={hero.id} className="w-28 h-28 sm:w-32 sm:h-32 drop-shadow-sm" />
                        </div>
                      </div>

                      <div className="relative -mt-3.5 mx-1 z-10 flex items-center justify-center">
                        <div
                          className="w-full py-1 px-3 rounded-xl border-[2.5px] border-[#5A3418] text-center font-extrabold text-lg sm:text-xl tracking-wide text-white text-stroke-brown-sm"
                          style={{
                            background: hero.ribbonBg,
                            boxShadow: `0 3px 0 ${hero.ribbonShadow}`,
                          }}
                        >
                          {hero.name}
                        </div>
                      </div>

                      <div className="mt-2.5 px-1.5 pb-1 flex items-center justify-between gap-1">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] font-extrabold text-[#5A3418] w-11">POWER</span>
                            <div className="flex items-center gap-0.5">
                              {Array.from({ length: 5 }).map((_, i) => (
                                <StarIcon key={i} filled={i < hero.pwr} className="w-3.5 h-3.5" />
                              ))}
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] font-extrabold text-[#5A3418] w-11">SPEED</span>
                            <div className="flex items-center gap-0.5">
                              {Array.from({ length: 5 }).map((_, i) => (
                                <StarIcon key={i} filled={i < hero.spd} className="w-3.5 h-3.5" />
                              ))}
                            </div>
                          </div>
                        </div>
                        <HeartBadgeIcon className="w-6 h-6 shrink-0" />
                      </div>
                    </button>

                    {isSelected && (
                      <div
                        className="absolute bottom-0.5 left-1/2 -translate-x-1/2 z-20 px-4 py-0.5 rounded-b-xl border-[3px] border-t-0 border-[#5E6AA8] font-extrabold text-xs tracking-wide text-white text-stroke-brown-sm whitespace-nowrap"
                        style={{
                          background: 'linear-gradient(90deg, #74C6FF 0%, #B794F4 100%)',
                        }}
                      >
                        PLAYER 1
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 mt-2 pb-2">
              <button
                type="button"
                onClick={() => startBattle(1)}
                className={`relative group px-9 sm:px-12 py-3 sm:py-3.5 rounded-[22px] border-[4px] font-extrabold text-2xl sm:text-3xl tracking-wider text-[#FFFBE6] text-stroke-brown flex items-center gap-3 transition-transform hover:scale-105 active:translate-y-1 cursor-pointer ${
                  isBossStage ? 'border-[#4C1D95]' : 'border-[#8F4E0A]'
                }`}
                style={
                  isBossStage
                    ? {
                        background: 'linear-gradient(180deg, #E2A3FF 0%, #9D4EDD 52%, #7B2CBF 100%)',
                        boxShadow:
                          '0 7px 0 #4C1D95, 0 12px 26px rgba(123, 44, 191, 0.45), inset 0 3px 0 rgba(255, 255, 255, 0.55)',
                      }
                    : {
                        background: 'linear-gradient(180deg, #FFF08C 0%, #FFC833 52%, #F59E12 100%)',
                        boxShadow:
                          '0 7px 0 #A85B08, 0 12px 24px rgba(168, 91, 8, 0.35), inset 0 3px 0 rgba(255, 255, 255, 0.7)',
                      }
                }
              >
                <span>{isBossStage ? '👑 FIGHT BOSS!' : 'BATTLE!'}</span>
                <span className="inline-flex items-center justify-center text-[#FFFBE6] drop-shadow">▶</span>
              </button>
              <span className="font-extrabold text-base sm:text-lg tracking-wide text-white text-stroke-brown-sm">
                {isBossStage ? 'SPELL FULL WORDS TO WIN!' : 'TAP TO FIGHT!'}
              </span>
            </div>
          </main>
        )}

        {/* ================= BATTLE ARENA SCREEN ================= */}
        {screen === 'battle' && (
          <main
            className={`flex-1 flex flex-col justify-between gap-2 sm:gap-3 ${
              stageShake === 'heavy'
                ? 'anim-stage-heavy'
                : stageShake === 'light'
                ? 'anim-stage-light'
                : ''
            }`}
          >
            {/* TOP BATTLE HUD */}
            <section className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 sm:gap-4 pt-1">
              {/* LEFT: PLAYER 1 HUD */}
              <div className="flex items-center gap-2 sm:gap-3">
                <div
                  className="relative z-10 w-16 h-16 sm:w-22 sm:h-22 rounded-full border-[4px] shrink-0 flex items-center justify-center overflow-hidden shadow-md"
                  style={{
                    background: selectedHero.hudRingBg,
                    borderColor: selectedHero.hudRingBorder,
                  }}
                >
                  <div className="w-[86%] h-[86%] rounded-full bg-[#FFF7D6] border-2 border-[#5A3418]/40 flex items-center justify-center overflow-hidden">
                    <HeroCharacterSvg id={selectedHero.id} avatarMode className="w-14 h-14 sm:w-20 sm:h-20" />
                  </div>
                </div>

                <div className="flex-1 min-w-0 -ml-3 sm:-ml-4 pl-3 sm:pl-4">
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap mb-1">
                    <span className="font-extrabold text-base sm:text-xl text-white text-stroke-brown-sm tracking-wide truncate">
                      {selectedHero.name}
                    </span>
                    <div className="hidden sm:flex items-center gap-0.5">
                      {Array.from({ length: selectedHero.stars }).map((_, i) => (
                        <StarIcon key={i} filled className="w-4 h-4" />
                      ))}
                    </div>
                  </div>
                  <div
                    className="rounded-full p-1 border-[3px] border-[#8A5016]"
                    style={{
                      background: selectedHero.hudBarBg,
                      boxShadow: '0 3px 0 rgba(90,52,24,0.35)',
                    }}
                  >
                    <div className="h-4 sm:h-5 rounded-full bg-[#6A3B1E]/65 overflow-hidden relative">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-[#FFF099]/90 transition-all duration-700 ease-out"
                        style={{ width: `${Math.max(0, p1Hp)}%` }}
                      />
                      <div
                        className="relative h-full rounded-full transition-all duration-200"
                        style={{
                          width: `${Math.max(0, p1Hp)}%`,
                          background:
                            p1Hp > 35
                              ? 'linear-gradient(180deg, #9BF06B 0%, #4DC248 100%)'
                              : 'linear-gradient(180deg, #FF9E75 0%, #EB4D3D 100%)',
                        }}
                      />
                      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-extrabold text-white drop-shadow tabular-nums">
                        {p1Hp} / 100
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 pl-1">
                    <HeartBadgeIcon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <div className="flex-1 max-w-[140px] h-2.5 sm:h-3 rounded-full bg-[#7A4A24]/60 border-2 border-[#6B3E1D] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, (p1Combo / 3) * 100)}%`,
                          background:
                            p1Combo >= 3
                              ? 'linear-gradient(90deg, #FFE052 0%, #FF7849 100%)'
                              : 'linear-gradient(90deg, #98ED6B 0%, #FFE052 100%)',
                        }}
                      />
                    </div>
                    {p1Combo > 0 && (
                      <span className="text-xs font-black text-[#FFE866] text-stroke-brown-sm tabular-nums whitespace-nowrap">
                        {p1Combo >= 3 ? `🔥 ×${p1Combo} MAX` : `⚡ ×${p1Combo}`}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* CENTER: ROUND 1 / BOSS STAGE + WOODEN TIMER + VS */}
              <div className="flex flex-col items-center">
                <WoodenTimerPlaque
                  round={round}
                  timeLeft={timeLeft}
                  label={isBossStage ? '👑 BOSS STAGE' : undefined}
                  bossMode={isBossStage}
                />
                <div className="mt-1.5 select-none leading-none flex items-center font-black text-3xl sm:text-4xl tracking-tight">
                  <span
                    className="inline-block -rotate-6 text-[#FF6B8B]"
                    style={{
                      WebkitTextStroke: '3px #FFFFFF',
                      paintOrder: 'stroke fill',
                      filter: 'drop-shadow(0 3px 0 #5A3418)',
                    }}
                  >
                    V
                  </span>
                  <span
                    className="inline-block rotate-6 -ml-1 text-[#45C7F2]"
                    style={{
                      WebkitTextStroke: '3px #FFFFFF',
                      paintOrder: 'stroke fill',
                      filter: 'drop-shadow(0 3px 0 #5A3418)',
                    }}
                  >
                    S
                  </span>
                </div>
              </div>

              {/* RIGHT: BOT / BOSS OPPONENT HUD */}
              <div className="flex items-center gap-2 sm:gap-3 flex-row-reverse">
                <div
                  className="relative z-10 w-16 h-16 sm:w-22 sm:h-22 rounded-full border-[4px] shrink-0 flex items-center justify-center overflow-hidden shadow-md"
                  style={{
                    background: botHero.hudRingBg,
                    borderColor: botHero.hudRingBorder,
                  }}
                >
                  <div className="w-[86%] h-[86%] rounded-full bg-[#FFF5F9] border-2 border-[#5A3418]/40 flex items-center justify-center overflow-hidden">
                    <HeroCharacterSvg id={botHero.id} avatarMode flip className="w-14 h-14 sm:w-20 sm:h-20" />
                  </div>
                </div>

                <div className="flex-1 min-w-0 -mr-3 sm:-mr-4 pr-3 sm:pr-4 text-right">
                  <div className="flex items-center justify-end gap-1.5 sm:gap-2 flex-wrap mb-1">
                    {isBossStage ? (
                      <span className="px-2 py-0.5 rounded-full bg-gradient-to-b from-[#FFE066] to-[#F59E0B] border-2 border-[#5A3418] text-[10px] sm:text-xs font-black text-[#5A3418]">
                        👑 BOSS
                      </span>
                    ) : (
                      <div className="hidden sm:flex items-center gap-0.5">
                        {Array.from({ length: botHero.stars }).map((_, i) => (
                          <StarIcon key={i} filled className="w-4 h-4" />
                        ))}
                      </div>
                    )}
                    <span className="font-extrabold text-base sm:text-xl text-white text-stroke-brown-sm tracking-wide truncate">
                      {botHero.name}
                    </span>
                  </div>
                  <div
                    className="rounded-full p-1 border-[3px]"
                    style={{
                      background: botHero.hudBarBg,
                      borderColor: isBossStage ? '#4C1D95' : '#964264',
                      boxShadow: '0 3px 0 rgba(90,52,24,0.35)',
                    }}
                  >
                    <div className="h-4 sm:h-5 rounded-full bg-[#6A3B1E]/65 overflow-hidden relative flex justify-end">
                      <div
                        className="absolute inset-y-0 right-0 rounded-full bg-[#FFF099]/90 transition-all duration-700 ease-out"
                        style={{ width: `${Math.max(0, (botHp / Math.max(1, botMaxHp)) * 100)}%` }}
                      />
                      <div
                        className="relative h-full rounded-full transition-all duration-200"
                        style={{
                          width: `${Math.max(0, (botHp / Math.max(1, botMaxHp)) * 100)}%`,
                          background: isBossStage
                            ? bossEnraged
                              ? 'linear-gradient(180deg, #FF7B54 0%, #D9264E 100%)'
                              : 'linear-gradient(180deg, #D58CFF 0%, #9333EA 100%)'
                            : botHp > 35
                            ? 'linear-gradient(180deg, #9BF06B 0%, #4DC248 100%)'
                            : 'linear-gradient(180deg, #FF9E75 0%, #EB4D3D 100%)',
                        }}
                      />
                      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-extrabold text-white drop-shadow tabular-nums">
                        {botHp} / {botMaxHp}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5 mt-1 pr-1">
                    {botWarning && (
                      <span className="text-xs font-black text-[#FF859D] text-stroke-brown-sm animate-pulse whitespace-nowrap">
                        ⚡ INCOMING!
                      </span>
                    )}
                    <div className="flex-1 max-w-[140px] h-2.5 sm:h-3 rounded-full bg-[#7A4A24]/60 border-2 border-[#6B3E1D] overflow-hidden flex justify-end">
                      <div
                        className="h-full rounded-full transition-all duration-150"
                        style={{
                          width: `${Math.min(100, botCharge)}%`,
                          background: botWarning
                            ? 'linear-gradient(90deg, #FF5E5B 0%, #FFD447 100%)'
                            : 'linear-gradient(90deg, #FF9AB8 0%, #FF6B8B 100%)',
                        }}
                      />
                    </div>
                    <HeartBadgeIcon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                  </div>
                </div>
              </div>
            </section>

            {/* CENTER FACE-OFF STAGE */}
            <section className="relative flex items-end justify-around min-h-[162px] sm:min-h-[210px] px-2 sm:px-12 pb-1">
              {moveCallout && (
                <div className="absolute top-0 left-1/2 -translate-x-1/2 z-30 pointer-events-none anim-move-banner">
                  <div
                    className="px-4 py-1 rounded-full border-[3px] border-[#5A3418] font-black text-xs sm:text-base text-white text-stroke-brown-sm whitespace-nowrap shadow-md"
                    style={{
                      background:
                        moveCallout.tone === 'blue'
                          ? 'linear-gradient(90deg, #4CC4FF 0%, #7C8CFF 100%)'
                          : moveCallout.tone === 'pink'
                          ? 'linear-gradient(90deg, #FF7A99 0%, #FF9B6B 100%)'
                          : 'linear-gradient(90deg, #FFD34D 0%, #FF8A3D 100%)',
                    }}
                  >
                    {moveCallout.text}
                  </div>
                </div>
              )}

              <div className="relative flex flex-col items-center">
                {p1Combo >= 2 && !battleOver && (
                  <div
                    key={p1Combo}
                    className="absolute -left-2 sm:-left-10 top-2 z-20 px-2.5 py-0.5 rounded-xl border-[2.5px] border-[#5A3418] bg-gradient-to-b from-[#FFE866] to-[#FF9D2E] font-black text-xs sm:text-sm text-white text-stroke-brown-sm anim-combo-pop whitespace-nowrap"
                  >
                    {p1Combo} COMBO!
                  </div>
                )}
                {damagePopup?.side === 'p1' && (
                  <div className="absolute -top-6 left-1/2 -translate-x-1/2 z-30 font-black text-xl sm:text-2xl text-[#FF5E5B] text-stroke-brown-sm anim-dmg whitespace-nowrap">
                    {damagePopup.text}
                  </div>
                )}
                <div
                  className={
                    p1Anim === 'dash'
                      ? 'anim-dash-right'
                      : p1Anim === 'clash'
                      ? 'anim-clash-right'
                      : p1Anim === 'hit'
                      ? 'anim-hit-left'
                      : 'anim-idle'
                  }
                >
                  <HeroCharacterSvg
                    id={selectedHero.id}
                    className="w-32 h-32 sm:w-44 sm:h-44 drop-shadow-[0_10px_8px_rgba(60,35,15,0.22)]"
                  />
                </div>
                <div className="w-24 sm:w-32 h-4 rounded-full bg-[#3E6B29]/28 -mt-3 blur-[1px]" />
              </div>

              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none flex items-center justify-center">
                {projectile && (
                  <div
                    className={`absolute ${
                      projectile.dir === 'right' ? 'anim-fly-right' : 'anim-fly-left'
                    } ${projectile.superSize ? 'text-6xl sm:text-7xl' : 'text-4xl sm:text-5xl'} drop-shadow-md`}
                  >
                    {projectile.icon}
                  </div>
                )}
                {poofFx && <PoofBurstSvg label={poofFx.label} variant={poofFx.variant} />}
              </div>

              <div className="relative flex flex-col items-center">
                {bossEnraged && !botWarning && !battleOver && (
                  <div className="absolute -top-3 right-0 sm:-right-4 z-20 px-2.5 py-0.5 rounded-full border-[2.5px] border-[#5A3418] bg-gradient-to-b from-[#FF8B3D] to-[#E11D48] font-black text-xs text-white text-stroke-brown-sm animate-pulse whitespace-nowrap">
                    🔥 BOSS RAGE!
                  </div>
                )}
                {botWarning && (
                  <div className="absolute -top-2 right-0 sm:-right-4 z-20 px-2.5 py-0.5 rounded-full border-[2.5px] border-[#5A3418] bg-gradient-to-b from-[#FF8AA2] to-[#FF526B] font-black text-xs text-white text-stroke-brown-sm animate-bounce whitespace-nowrap">
                    ⚡ 格擋時機!
                  </div>
                )}
                {damagePopup?.side === 'bot' && (
                  <div className="absolute -top-6 left-1/2 -translate-x-1/2 z-30 font-black text-xl sm:text-2xl text-[#FFE047] text-stroke-brown-sm anim-dmg whitespace-nowrap">
                    {damagePopup.text}
                  </div>
                )}
                <div
                  className={
                    botAnim === 'dash'
                      ? 'anim-dash-left'
                      : botAnim === 'clash'
                      ? 'anim-clash-left'
                      : botAnim === 'hit'
                      ? 'anim-hit-right'
                      : 'anim-idle-delay'
                  }
                >
                  <HeroCharacterSvg
                    id={botHero.id}
                    flip
                    className={
                      isBossStage
                        ? `w-38 h-38 sm:w-52 sm:h-52 ${
                            bossEnraged
                              ? 'drop-shadow-[0_0_18px_rgba(255,90,60,0.85)]'
                              : 'drop-shadow-[0_12px_12px_rgba(76,29,149,0.35)]'
                          }`
                        : 'w-32 h-32 sm:w-44 sm:h-44 drop-shadow-[0_10px_8px_rgba(60,35,15,0.22)]'
                    }
                  />
                </div>
                <div
                  className={`${
                    isBossStage ? 'w-32 sm:w-40' : 'w-24 sm:w-32'
                  } h-4 rounded-full bg-[#3E6B29]/28 -mt-3 blur-[1px]`}
                />
              </div>
            </section>

            {/* BOTTOM WOODEN VINE-WRAPPED BOARD */}
            <section className="pb-2">
              <VineSpellBoard
                title={
                  battleOver
                    ? battleOver === 'win'
                      ? isBossStage
                        ? '👑 BOSS DEFEATED! 👑'
                        : 'K.O. VICTORY!'
                      : 'TIME UP · GREAT TRY!'
                    : gameMode === 'boss'
                    ? '👑 SPELL TO DEFEAT BOSS!'
                    : gameMode === 'spell'
                    ? 'BUILD THE WORD!'
                    : 'LISTEN & PICK!'
                }
                progressText={
                  !battleOver
                    ? `單字 ${Math.min(correctCount + 1, totalRoundWords)} / ${totalRoundWords}`
                    : undefined
                }
                shake={boardShake}
              >
                {battleOver ? (
                  <div className="flex flex-col items-center text-center py-2 gap-3">
                    <div className="text-3xl sm:text-4xl font-extrabold text-[#5A3418]">
                      {battleOver === 'win'
                        ? isBossStage
                          ? `🏆 ${selectedHero.name} DEFEATED KING DRAGON!`
                          : `🎉 ${selectedHero.name} WINS!`
                        : `💪 NICE TRY, ${selectedHero.name}!`}
                    </div>
                    <p className="text-sm sm:text-base font-bold text-[#7A5433] m-0">
                      已完成單字：<span className="text-[#D97706] tabular-nums">{correctCount} / {totalRoundWords}</span>
                      {' · '}
                      Max Combo: <span className="text-[#2F9E44] tabular-nums">{bestStreak}</span>
                      {' · '}
                      Clashes: <span className="text-[#26689E] tabular-nums">{clashCount}</span>
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-3 mt-1">
                      <button
                        type="button"
                        onClick={() =>
                          startBattle(battleOver === 'win' && !isBossStage ? round + 1 : round)
                        }
                        className="px-7 py-2.5 rounded-2xl border-[3.5px] border-[#8F4E0A] font-extrabold text-lg text-[#FFFBE6] text-stroke-brown-sm cursor-pointer transition-transform hover:scale-105"
                        style={{
                          background: 'linear-gradient(180deg, #FFF08C 0%, #FFC233 100%)',
                          boxShadow: '0 5px 0 #A85B08',
                        }}
                      >
                        {isBossStage
                          ? '👑 REMATCH BOSS ▶'
                          : battleOver === 'win'
                          ? `NEXT ROUND (${round + 1}) ▶`
                          : 'PLAY AGAIN ▶'}
                      </button>
                      {!isBossStage && battleOver === 'win' && (
                        <button
                          type="button"
                          onClick={() => startBattle(1, 'boss')}
                          className="px-6 py-2.5 rounded-2xl border-[3.5px] border-[#4C1D95] font-extrabold text-lg text-white text-stroke-brown-sm cursor-pointer transition-transform hover:scale-105"
                          style={{
                            background: 'linear-gradient(180deg, #D58CFF 0%, #9333EA 100%)',
                            boxShadow: '0 5px 0 #4C1D95',
                          }}
                        >
                          👑 挑戰大魔王! ▶
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          playClick();
                          setScreen('lobby');
                        }}
                        className="px-5 py-2.5 rounded-2xl border-[3px] border-[#5A3418] bg-[#FFFDF7] font-extrabold text-base text-[#5A3418] cursor-pointer hover:bg-[#FFF0CC] shadow-[0_4px_0_#5A3418]"
                      >
                        CHOOSE HERO
                      </button>
                    </div>
                  </div>
                ) : gameMode === 'boss' ? (
                  /* BOSS STAGE: BIG LOWERCASE LETTER-BY-LETTER SPELLING */
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-col lg:flex-row items-center justify-center gap-3 sm:gap-4">
                      {/* Clue Cluster */}
                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border-[3px] border-[#8B5CF6] bg-[#FAF5FF] flex items-center justify-center text-3xl sm:text-4xl shadow-inner select-none">
                          {currentItem.emoji || '⭐'}
                        </div>
                        <button
                          type="button"
                          onClick={() => speakWord(parsedBoss.cleanWord)}
                          aria-label="Play word pronunciation"
                          title="發音"
                          className="w-12 h-12 rounded-full border-[3px] border-[#26689E] text-white flex items-center justify-center transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer shrink-0"
                          style={{
                            background: 'linear-gradient(180deg, #7CD6FF 0%, #319BE8 100%)',
                            boxShadow: '0 4px 0 #26689E, inset 0 2px 0 rgba(255,255,255,0.55)',
                          }}
                        >
                          <Volume2 className="w-6 h-6 stroke-[2.8]" />
                        </button>
                        {currentItem.meaning && (
                          <span className="font-extrabold text-lg sm:text-xl text-[#4A2E1B] whitespace-nowrap">
                            {currentItem.meaning}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={handleBossHint}
                          aria-label="Reveal next letter hint"
                          title="提示下一個字母"
                          className="w-9 h-9 rounded-full border-[2.5px] border-[#9C651C] text-[#5A3418] flex items-center justify-center transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer shrink-0"
                          style={{
                            background: 'linear-gradient(180deg, #FFF2A6 0%, #FFD257 100%)',
                            boxShadow: '0 2.5px 0 #9C651C',
                          }}
                        >
                          <Lightbulb className="w-4 h-4 stroke-[2.6]" />
                        </button>
                      </div>

                      {/* Locked Article + Big Lowercase Letter Slots */}
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {parsedBoss.prefix && <LockedArticleTile text={parsedBoss.prefix} />}
                        {(() => {
                          let flatIdx = 0;
                          return parsedBoss.groups.map((grp, gIdx) => (
                            <div key={gIdx} className="flex flex-wrap items-center justify-center gap-1.5 mr-2 last:mr-0">
                              {grp.split('').map((_, cIdx) => {
                                const idx = flatIdx++;
                                const ent = bossTyped[idx];
                                const isNext = idx === bossTyped.length;
                                const theme = ent
                                  ? PUZZLE_THEMES[ent.themeIdx % PUZZLE_THEMES.length]
                                  : null;
                                return ent && theme ? (
                                  <button
                                    key={cIdx}
                                    type="button"
                                    onClick={() => handleBossRemoveSlot(idx)}
                                    className="w-11 h-13 sm:w-13 sm:h-15 rounded-xl border-[3px] font-black text-3xl sm:text-4xl lowercase leading-none flex items-center justify-center cursor-pointer transition-transform hover:scale-105 anim-slot-pop"
                                    style={{
                                      background: `linear-gradient(180deg, ${theme.top} 0%, ${theme.bottom} 100%)`,
                                      borderColor: theme.stroke,
                                      color: theme.textColor,
                                      boxShadow: `0 4px 0 ${theme.shadow}`,
                                    }}
                                  >
                                    {ent.ch}
                                  </button>
                                ) : (
                                  <div
                                    key={cIdx}
                                    className={`w-11 h-13 sm:w-13 sm:h-15 rounded-xl border-[3px] border-dashed flex items-end justify-center pb-2.5 ${
                                      isNext
                                        ? 'border-[#9333EA] bg-[#FAF0FF] ring-3 ring-[#D8B4FE]'
                                        : 'border-[#CCA87C] bg-[#FAF0DC]'
                                    }`}
                                  >
                                    <span
                                      className={`w-5 h-1 rounded-full ${
                                        isNext ? 'bg-[#9333EA]' : 'bg-[#CFAF86]'
                                      }`}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          ));
                        })()}
                      </div>
                    </div>

                    {/* Bottom Row: Big Colorful Lowercase Letter Bank + GO! + Backspace */}
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2 border-t-2 border-[#EED9B4]/80">
                      <div className="text-xs sm:text-sm font-black text-[#6D28D9] leading-tight text-center uppercase tracking-tight pr-1 shrink-0">
                        <div>SPELL TO ATTACK</div>
                        <div>KING DRAGON!</div>
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {bossLetterPool.map((tile) => {
                          const theme = PUZZLE_THEMES[tile.themeIdx % PUZZLE_THEMES.length];
                          return (
                            <button
                              key={tile.id}
                              type="button"
                              disabled={tile.used || isAnimating}
                              onClick={() => pickBossLetter(tile)}
                              className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl border-[3px] font-black text-3xl sm:text-[34px] lowercase leading-none flex items-center justify-center transition-transform hover:scale-108 active:translate-y-0.5 disabled:opacity-25 disabled:scale-90 cursor-pointer select-none"
                              style={{
                                background: `linear-gradient(180deg, ${theme.top} 0%, ${theme.bottom} 100%)`,
                                borderColor: theme.stroke,
                                color: theme.textColor,
                                boxShadow: tile.used
                                  ? 'none'
                                  : `0 4px 0 ${theme.shadow}, inset 0 2px 0 rgba(255,255,255,0.55)`,
                              }}
                            >
                              {tile.ch}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2.5 ml-1">
                        <button
                          type="button"
                          onClick={handleBossCheck}
                          disabled={bossTyped.length === 0 || isAnimating}
                          className="h-14 px-6 rounded-2xl border-[3px] border-[#2C7029] font-extrabold text-xl sm:text-2xl text-white text-stroke-brown-sm flex items-center gap-1.5 transition-transform hover:scale-105 active:translate-y-0.5 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                          style={{
                            background: 'linear-gradient(180deg, #8CE86B 0%, #48BA42 100%)',
                            boxShadow: '0 4px 0 #2C7029, inset 0 2px 0 rgba(255,255,255,0.45)',
                          }}
                        >
                          <Check className="w-6 h-6 stroke-[3.5]" />
                          <span>GO!</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleBossBackspace}
                          disabled={bossTyped.length === 0 || isAnimating}
                          aria-label="Remove last letter"
                          title="Backspace"
                          className="h-14 w-14 rounded-2xl border-[3px] border-[#A63A59] text-white flex items-center justify-center transition-transform hover:scale-105 active:translate-y-0.5 disabled:opacity-45 cursor-pointer"
                          style={{
                            background: 'linear-gradient(180deg, #FF9BB6 0%, #EB5D84 100%)',
                            boxShadow: '0 4px 0 #A63A59, inset 0 2px 0 rgba(255,255,255,0.45)',
                          }}
                        >
                          <Delete className="w-6 h-6 stroke-[2.8]" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : gameMode === 'spell' ? (
                  /* BUILD THE WORD! SYLLABLE JIGSAW PUZZLE UI */
                  <div className="flex flex-col gap-4">
                    {/* Top Row: Picture + Blue Speaker + Meaning + Locked "a" + Interlocking Puzzle Slots */}
                    <div className="flex flex-col lg:flex-row items-center justify-center gap-3 sm:gap-4">
                      {/* Clue Cluster */}
                      <div className="flex items-center gap-2.5 shrink-0">
                        <div
                          className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border-[3px] border-[#C99A60] bg-[#FFF8E6] flex items-center justify-center text-3xl sm:text-4xl shadow-inner select-none"
                          aria-label="Word picture clue"
                        >
                          {currentItem.emoji || '⭐'}
                        </div>

                        <button
                          type="button"
                          onClick={() => speakWord(parsedCurrent.cleanWord)}
                          aria-label="Play word pronunciation"
                          title="發音"
                          className="w-12 h-12 rounded-full border-[3px] border-[#26689E] text-white flex items-center justify-center transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer shrink-0"
                          style={{
                            background: 'linear-gradient(180deg, #7CD6FF 0%, #319BE8 100%)',
                            boxShadow: '0 4px 0 #26689E, inset 0 2px 0 rgba(255,255,255,0.55)',
                          }}
                        >
                          <Volume2 className="w-6 h-6 stroke-[2.8]" />
                        </button>

                        {currentItem.meaning && (
                          <span className="font-extrabold text-lg sm:text-xl text-[#4A2E1B] whitespace-nowrap">
                            {currentItem.meaning}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={handleHint}
                          aria-label="Reveal next syllable hint"
                          title="提示下一個音節"
                          className="w-9 h-9 rounded-full border-[2.5px] border-[#9C651C] text-[#5A3418] flex items-center justify-center transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer shrink-0"
                          style={{
                            background: 'linear-gradient(180deg, #FFF2A6 0%, #FFD257 100%)',
                            boxShadow: '0 2.5px 0 #9C651C',
                          }}
                        >
                          <Lightbulb className="w-4 h-4 stroke-[2.6]" />
                        </button>
                      </div>

                      {/* Locked Article Tile ("a" 🔒) + Interlocking Puzzle Track */}
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {parsedCurrent.prefix && <LockedArticleTile text={parsedCurrent.prefix} />}

                        <div className="flex flex-wrap items-center justify-center gap-y-2">
                          {parsedCurrent.syllables.map((targetSyl, idx) => {
                            const placed = placedSyllables[idx];
                            const isFirst = idx === 0;
                            const isLast = idx === parsedCurrent.syllables.length - 1;
                            const overlapClass = idx > 0 ? '-ml-3.5' : '';

                            return (
                              <div key={idx} className={overlapClass} style={{ zIndex: 20 - idx }}>
                                {placed ? (
                                  <JigsawPuzzlePiece
                                    text={placed.text}
                                    theme={PUZZLE_THEMES[placed.themeIdx % PUZZLE_THEMES.length]}
                                    hasLeftNotch={!isFirst}
                                    hasRightTab={!isLast}
                                    onClick={() => handleRemoveSlot(idx)}
                                    className="anim-slot-pop"
                                  />
                                ) : (
                                  <DashedPuzzleSlot
                                    syllableLen={targetSyl.length}
                                    hasLeftNotch={!isFirst}
                                    hasRightTab={!isLast}
                                    isNext={idx === placedSyllables.length}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Bottom Row: "TAP THE SYLLABLES IN ORDER!" + Colorful Jigsaw Syllable Pieces + GO! + Backspace */}
                    <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 pt-2 border-t-2 border-[#EED9B4]/80">
                      <div className="text-xs sm:text-sm font-black text-[#6B4423] leading-tight text-center uppercase tracking-tight pr-1 shrink-0">
                        <div>TAP THE SYLLABLES</div>
                        <div>IN ORDER!</div>
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
                        {syllablePool.map((tile) => (
                          <JigsawPuzzlePiece
                            key={tile.id}
                            text={tile.text}
                            theme={PUZZLE_THEMES[tile.themeIdx % PUZZLE_THEMES.length]}
                            hasLeftNotch={false}
                            hasRightTab={true}
                            disabled={tile.used || isAnimating}
                            onClick={() => pickSyllable(tile)}
                          />
                        ))}
                      </div>

                      <div className="flex items-center gap-2.5 ml-1">
                        <button
                          type="button"
                          onClick={handleCheckWord}
                          disabled={placedSyllables.length === 0 || isAnimating}
                          className="h-14 px-6 rounded-2xl border-[3px] border-[#2C7029] font-extrabold text-xl sm:text-2xl text-white text-stroke-brown-sm flex items-center gap-1.5 transition-transform hover:scale-105 active:translate-y-0.5 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                          style={{
                            background: 'linear-gradient(180deg, #8CE86B 0%, #48BA42 100%)',
                            boxShadow: '0 4px 0 #2C7029, inset 0 2px 0 rgba(255,255,255,0.45)',
                          }}
                        >
                          <Check className="w-6 h-6 stroke-[3.5]" />
                          <span>GO!</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleBackspace}
                          disabled={placedSyllables.length === 0 || isAnimating}
                          aria-label="Remove last syllable"
                          title="Backspace"
                          className="h-14 w-14 rounded-2xl border-[3px] border-[#A63A59] text-white flex items-center justify-center transition-transform hover:scale-105 active:translate-y-0.5 disabled:opacity-45 cursor-pointer"
                          style={{
                            background: 'linear-gradient(180deg, #FF9BB6 0%, #EB5D84 100%)',
                            boxShadow: '0 4px 0 #A63A59, inset 0 2px 0 rgba(255,255,255,0.45)',
                          }}
                        >
                          <Delete className="w-6 h-6 stroke-[2.8]" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* LISTEN & PICK MODE */
                  <div className="flex flex-col items-center gap-4">
                    <div className="flex items-center justify-center gap-4">
                      <div className="w-20 h-20 rounded-2xl border-[3px] border-[#C99A60] bg-[#FFF8E6] flex items-center justify-center text-5xl shadow-inner">
                        {currentItem.emoji || '⭐'}
                      </div>
                      <button
                        type="button"
                        onClick={() => speakWord(parsedCurrent.cleanWord)}
                        className="h-12 px-5 rounded-full border-[3px] border-[#26689E] font-extrabold text-base text-white flex items-center gap-2 transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer"
                        style={{
                          background: 'linear-gradient(180deg, #74D2FF 0%, #339BE8 100%)',
                          boxShadow: '0 4px 0 #26689E',
                        }}
                      >
                        <Volume2 className="w-5 h-5 stroke-[2.8]" />
                        <span>🔊 發音 Listen</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full">
                      {listenOptions.map((opt, idx) => {
                        const st = CHOICE_STYLES[idx % CHOICE_STYLES.length];
                        const cleanOpt = parseSyllableWord(opt).cleanWord;
                        return (
                          <button
                            key={opt.word}
                            type="button"
                            disabled={isAnimating}
                            onClick={() => {
                              if (opt.word === currentItem.word) handleCorrectAnswer();
                              else handleWrongAnswer(true);
                            }}
                            className="py-4 px-5 rounded-2xl border-[3px] border-[#5A3418] font-black text-2xl sm:text-3xl text-white text-stroke-brown-sm transition-transform hover:scale-[1.03] active:translate-y-0.5 cursor-pointer lowercase"
                            style={{
                              background: st.bg,
                              boxShadow: `0 5px 0 ${st.shadow}, inset 0 2px 0 rgba(255,255,255,0.45)`,
                            }}
                          >
                            {cleanOpt.toLowerCase()}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </VineSpellBoard>
            </section>
          </main>
        )}
      </div>

      {/* ================= CUSTOM WORD BANK & SHARE MODAL ================= */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#2E1B0E]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditorOpen(false);
          }}
        >
          <div
            className="w-full max-w-[560px] max-h-[90vh] overflow-y-auto rounded-[28px] border-[4px] border-[#5A3418] p-5 sm:p-6"
            style={{
              background: 'linear-gradient(180deg, #FFFDF7 0%, #FFF3D6 100%)',
              boxShadow: '0 10px 0 #5A3418, 0 20px 40px rgba(0,0,0,0.28)',
            }}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#E89B1E]" />
                <h2 className="m-0 text-xl sm:text-2xl font-extrabold text-[#5A3418]">
                  自訂單字庫 (1–15 字)
                </h2>
              </div>
              <span className="font-extrabold text-sm text-[#9A5D1F] tabular-nums">
                {draftCount} / 15
              </span>
            </div>

            <p className="text-sm font-semibold text-[#7A5433] mt-0 mb-3 leading-relaxed">
              格式：<code className="px-1.5 py-0.5 rounded bg-[#FFE8B3] text-[#5A3418]">英文單字 | Emoji | 中文(可省略)</code>。也可用 <code className="px-1.5 py-0.5 rounded bg-[#FFE8B3] text-[#5A3418]">-</code> 自訂音節切分（如 <code className="px-1.5 py-0.5 rounded bg-[#FFE8B3] text-[#5A3418]">a pho-tog-ra-pher | 📷 | 攝影師</code>）。
            </p>

            <textarea
              value={wordDraft}
              onChange={(e) => setWordDraft(e.target.value)}
              rows={7}
              className="w-full rounded-2xl border-[3px] border-[#8A572A] bg-white p-3 text-base font-bold text-[#4A2E1B] focus:outline-none focus:ring-4 focus:ring-[#FFD84D]/60"
              placeholder="a photographer | 📷✨ | 攝影師"
            />

            <div className="mt-4 p-3.5 rounded-2xl bg-[#FFF7E2] border-2 border-[#D9AE73] space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={copyShareLink}
                  className="px-3.5 py-2 rounded-xl border-[2.5px] border-[#26689E] font-extrabold text-xs sm:text-sm text-white flex items-center gap-1.5 cursor-pointer transition-transform hover:scale-105"
                  style={{
                    background: 'linear-gradient(180deg, #74D2FF 0%, #339BE8 100%)',
                    boxShadow: '0 3px 0 #26689E',
                  }}
                >
                  <Copy className="w-4 h-4" />
                  <span>{copiedBanner ? '已複製分享網址！' : '產生並複製分享網址'}</span>
                </button>

                <button
                  type="button"
                  onClick={downloadStandaloneHtml}
                  className="px-3.5 py-2 rounded-xl border-[2.5px] border-[#5A3418] bg-[#FFFDF7] font-extrabold text-xs sm:text-sm text-[#5A3418] flex items-center gap-1.5 cursor-pointer hover:bg-[#FFEBB8] shadow-[0_3px_0_#5A3418]"
                >
                  <Download className="w-4 h-4" />
                  <span>下載單檔 HTML</span>
                </button>

                <button
                  type="button"
                  onClick={resetDefaultWords}
                  className="px-3 py-2 rounded-xl border-[2.5px] border-[#8A572A] bg-white font-bold text-xs sm:text-sm text-[#7A5433] flex items-center gap-1 cursor-pointer hover:bg-[#FFF0CC]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>預設 6 字</span>
                </button>
              </div>

              {shareUrl && (
                <input
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full rounded-xl border-2 border-[#C99A60] bg-white px-3 py-2 text-xs font-mono text-[#5A3418]"
                />
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 mt-5">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-5 py-2.5 rounded-2xl border-[3px] border-[#5A3418] bg-white font-extrabold text-sm text-[#5A3418] cursor-pointer hover:bg-[#FFF0CC] shadow-[0_3px_0_#5A3418]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => saveWords(true)}
                className="px-6 py-2.5 rounded-2xl border-[3px] border-[#2C7029] font-extrabold text-sm text-white text-stroke-brown-sm cursor-pointer transition-transform hover:scale-105"
                style={{
                  background: 'linear-gradient(180deg, #8CE86B 0%, #48BA42 100%)',
                  boxShadow: '0 4px 0 #2C7029',
                }}
              >
                儲存單字
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

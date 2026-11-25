"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { summarize, toggleSelection, type BetType, type Selection, type SlipSummary } from "@/lib/betslip";

interface BetslipState {
  selections: Selection[];
  type: BetType;
  stake: number;
  summary: SlipSummary;
  sheetOpen: boolean;
  authOpen: boolean;
  toast: string | null;
  /** Outcome ids the server reported as no longer bettable. */
  unavailable: number[];
  isSelected: (outcomeId: number) => boolean;
  toggle: (s: Selection) => void;
  applyOddsChanges: (changes: { outcomeId: number; odds: number }[]) => void;
  markUnavailable: (ids: number[]) => void;
  remove: (outcomeId: number) => void;
  clear: () => void;
  setType: (t: BetType) => void;
  setStake: (n: number) => void;
  setSheetOpen: (v: boolean) => void;
  setAuthOpen: (v: boolean) => void;
  showToast: (msg: string) => void;
}

const Ctx = createContext<BetslipState | null>(null);
const STORAGE_KEY = "onbet.betslip.v1";

/** Per-viewer convenience only; the server is the source of truth once bets are placed. */
function load(): { selections: Selection[]; type: BetType; stake: number } | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function BetslipProvider({ children }: { children: ReactNode }) {
  const [selections, setSelections] = useState<Selection[]>([]);
  const [type, setType] = useState<BetType>("multi");
  const [stake, setStake] = useState(500_000);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<number[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const saved = load();
    if (saved && Array.isArray(saved.selections)) {
      setSelections(saved.selections);
      if (saved.type === "single" || saved.type === "multi") setType(saved.type);
      if (Number.isFinite(saved.stake)) setStake(saved.stake);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ selections, type, stake }));
    } catch {
      /* storage unavailable (private mode) — slip still works in memory */
    }
  }, [selections, type, stake, loaded]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2500);
  }, []);

  const value = useMemo<BetslipState>(
    () => ({
      selections,
      type,
      stake,
      summary: summarize(selections, type, stake),
      sheetOpen,
      authOpen,
      toast,
      unavailable,
      isSelected: (id) => selections.some((s) => s.outcomeId === id),
      toggle: (s) => setSelections((list) => toggleSelection(list, s)),
      applyOddsChanges: (changes) =>
        setSelections((list) => list.map((s) => ({ ...s, odds: changes.find((c) => c.outcomeId === s.outcomeId)?.odds ?? s.odds }))),
      markUnavailable: setUnavailable,
      remove: (id) => {
        setSelections((list) => list.filter((s) => s.outcomeId !== id));
        setUnavailable((u) => u.filter((x) => x !== id));
      },
      clear: () => {
        setSelections([]);
        setUnavailable([]);
      },
      setType,
      setStake,
      setSheetOpen,
      setAuthOpen,
      showToast,
    }),
    [selections, type, stake, sheetOpen, authOpen, toast, unavailable, showToast],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useBetslip(): BetslipState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useBetslip must be used inside <BetslipProvider>");
  return v;
}

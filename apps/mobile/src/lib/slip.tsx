import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { toggleSelection, type BetType, type Selection } from "./betslip";

interface Slip {
  selections: Selection[];
  type: BetType;
  stake: number;
  unavailable: number[];
  toggle: (s: Selection) => void;
  remove: (outcomeId: number) => void;
  clear: () => void;
  setType: (t: BetType) => void;
  setStake: (n: number) => void;
  applyOddsChanges: (changes: { outcomeId: number; odds: number }[]) => void;
  markUnavailable: (ids: number[]) => void;
  has: (outcomeId: number) => boolean;
}

const Ctx = createContext<Slip | null>(null);

export function SlipProvider({ children }: { children: ReactNode }) {
  const [selections, setSelections] = useState<Selection[]>([]);
  const [type, setType] = useState<BetType>("multi");
  const [stake, setStake] = useState(100_000);
  const [unavailable, setUnavailable] = useState<number[]>([]);

  const toggle = useCallback((x: Selection) => setSelections((l) => toggleSelection(l, x)), []);
  const remove = useCallback((id: number) => {
    setSelections((l) => l.filter((x) => x.outcomeId !== id));
    setUnavailable((u) => u.filter((x) => x !== id));
  }, []);
  const clear = useCallback(() => {
    setSelections([]);
    setUnavailable([]);
  }, []);
  const applyOddsChanges = useCallback((changes: { outcomeId: number; odds: number }[]) => {
    const m = new Map(changes.map((c) => [c.outcomeId, c.odds]));
    setSelections((l) => l.map((x) => (m.has(x.outcomeId) ? { ...x, odds: m.get(x.outcomeId)! } : x)));
  }, []);

  const value = useMemo<Slip>(
    () => ({
      selections,
      type,
      stake,
      unavailable,
      toggle,
      remove,
      clear,
      setType,
      setStake,
      applyOddsChanges,
      markUnavailable: setUnavailable,
      has: (id) => selections.some((x) => x.outcomeId === id),
    }),
    [selections, type, stake, unavailable, toggle, remove, clear, applyOddsChanges],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSlip(): Slip {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSlip outside SlipProvider");
  return s;
}

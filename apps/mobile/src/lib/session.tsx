import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, setAuthToken, setUnauthorizedHandler, type Me } from "./api";
import { getItem, KEYS, removeItem, setItem } from "./storage";
import { disablePush } from "./push";

interface Session {
  ready: boolean;
  me: Me | null;
  /** The user turned on the fingerprint lock and hasn't unlocked yet in this app run. */
  locked: boolean;
  biometric: boolean;
  signIn: (token: string, me: Me) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  unlock: () => void;
  setBiometric: (on: boolean) => Promise<void>;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [locked, setLocked] = useState(false);
  const [biometric, setBio] = useState(false);

  const clear = useCallback(async () => {
    setAuthToken(null);
    setMe(null);
    setLocked(false);
    await removeItem(KEYS.token);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => void clear());
    void (async () => {
      const [token, bio] = await Promise.all([getItem(KEYS.token), getItem(KEYS.biometric)]);
      setBio(bio === "1");
      if (token) {
        setAuthToken(token);
        try {
          setMe(await api<Me>("/v1/me"));
          if (bio === "1") setLocked(true);
        } catch (e) {
          // offline: keep the token, the screens show the offline state; 401 clears it via the handler
          if ((e as { status?: number }).status === 401) await clear();
        }
      }
      setReady(true);
    })();
    return () => setUnauthorizedHandler(null);
  }, [clear]);

  const signIn = useCallback(async (token: string, m: Me) => {
    await setItem(KEYS.token, token);
    setAuthToken(token);
    setMe(m);
    setLocked(false);
  }, []);

  const signOut = useCallback(async () => {
    await disablePush();
    await api("/v1/auth/logout", { method: "POST", body: {} }).catch(() => {});
    await clear();
  }, [clear]);

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>("/v1/me"));
    } catch {
      /* keep last */
    }
  }, []);

  const setBiometric = useCallback(async (on: boolean) => {
    if (on) await setItem(KEYS.biometric, "1");
    else await removeItem(KEYS.biometric);
    setBio(on);
  }, []);

  const value = useMemo(
    () => ({ ready, me, locked, biometric, signIn, signOut, refresh, unlock: () => setLocked(false), setBiometric }),
    [ready, me, locked, biometric, signIn, signOut, refresh, setBiometric],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}

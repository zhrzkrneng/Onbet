import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { api, ApiError } from "./api";

/**
 * Loads a GET endpoint; reloads when the screen gains focus and every `pollMs` while focused.
 * Keeps the last data during refreshes; `offline` is true only when nothing could be loaded.
 */
export function useData<T>(path: string | null, pollMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const current = useRef(path);
  current.current = path;

  const load = useCallback(async () => {
    if (!path) return;
    try {
      const d = await api<T>(path);
      if (current.current === path) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (current.current === path) setError(e instanceof ApiError ? e : new ApiError(0, "network", {}));
    }
  }, [path]);

  useEffect(() => {
    setData(null);
    setError(null);
  }, [path]);

  useFocusEffect(
    useCallback(() => {
      void load();
      if (!pollMs) return;
      const t = setInterval(() => void load(), pollMs);
      return () => clearInterval(t);
    }, [load, pollMs]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  return { data, setData, error, offline: !data && error?.code === "network", refreshing, refresh, reload: load };
}

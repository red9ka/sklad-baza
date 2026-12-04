import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export interface FetchState<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
  reload: () => void;
}

export function useFetch<T>(loader: () => Promise<T>, deps: unknown[]): FetchState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);

  const loaderRef = loader;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loaderRef()
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  return { data, error, loading, reload };
}

export function useDebounced<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/**
 * Сколько строк списка помещается на экран. Пересчитывается при изменении размера окна:
 * список не прокручивается целиком, а листается страницами по этому числу строк.
 */
export function useFitRows(
  rowHeight = 38,
  minRows = 5,
): { containerRef: RefObject<HTMLDivElement | null>; pageSize: number } {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pageSize, setPageSize] = useState(minRows);

  useEffect(() => {
    const measure = (): void => {
      const top = containerRef.current?.getBoundingClientRect().top ?? 240;
      // запас на шапку таблицы, панель поиска, листалку и отступ снизу
      const available = window.innerHeight - top - 130;
      setPageSize(Math.max(minRows, Math.floor(available / rowHeight)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [rowHeight, minRows]);

  return { containerRef, pageSize };
}

/**
 * Сообщение, переданное при переходе (`navigate(path, { state: { notice } })`).
 * Возвращается один раз: адрес сразу очищается, чтобы F5 не показывал его снова.
 */
export function useFlash(): string | null {
  const location = useLocation();
  const navigate = useNavigate();
  const [notice] = useState<string | null>(
    () => (location.state as { notice?: string } | null)?.notice ?? null,
  );

  useEffect(() => {
    if (!notice) return;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return notice;
}

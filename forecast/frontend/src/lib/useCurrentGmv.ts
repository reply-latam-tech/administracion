'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { currentGmvPeriod, type CurrentGmv } from '@/lib/currentGmv';

export function useCurrentGmv(enabled = true) {
  const { session } = useAuth();
  const token = session?.access_token;
  const [error, setError] = useState<'session' | 'unavailable' | null>(null);
  const [snapshot, setSnapshot] = useState<CurrentGmv>(() => ({
    period: currentGmvPeriod(), bySeller: {}, closedBySeller: {} as Record<string, number>
  }));

  useEffect(() => {
    if (!enabled || !token || token === 'mock-token-dev') {
      setSnapshot({ period: currentGmvPeriod(), bySeller: {}, closedBySeller: {} });
      setError(enabled && token === 'mock-token-dev' ? 'session' : null);
      return;
    }
    let active = true;
    let pending = false;

    async function refresh() {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      const period = currentGmvPeriod();
      try {
        const response = await fetch('/api/gmv-corriente', {
          headers: { Authorization: 'Bearer ' + token },
          cache: 'no-store'
        });
        if (response.status === 401 || response.status === 403) {
          if (active) {
            setError('session');
            setSnapshot({ period, bySeller: {}, closedBySeller: {} });
          }
          return;
        }
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const payload: CurrentGmv = await response.json();
        if (active) {
          setSnapshot(payload);
          setError(null);
        }
      } catch (error) {
        console.error('Error al consultar la proyección diaria de GMV:', error);
        if (active) {
          setError('unavailable');
          setSnapshot(previous => previous.period === period ? previous : { period, bySeller: {}, closedBySeller: {} });
        }
      } finally {
        pending = false;
      }
    }

    void refresh();
    const timer = window.setInterval(refresh, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [token, enabled]);

  return { ...snapshot, error };
}

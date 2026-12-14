'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { currentGmvPeriod, type CurrentGmv } from '@/lib/currentGmv';

export function useCurrentGmv(enabled = true) {
  const { session } = useAuth();
  const token = session?.access_token;
  const [snapshot, setSnapshot] = useState<CurrentGmv>(() => ({
    period: currentGmvPeriod(), bySeller: {}, closedBySeller: {} as Record<string, number>
  }));

  useEffect(() => {
    if (!enabled || !token) {
      setSnapshot({ period: currentGmvPeriod(), bySeller: {}, closedBySeller: {} });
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
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const payload: CurrentGmv = await response.json();
        if (active) setSnapshot(payload);
      } catch (error) {
        console.error('Error al consultar la proyección diaria de GMV:', error);
        if (active) setSnapshot(previous => previous.period === period ? previous : { period, bySeller: {}, closedBySeller: {} });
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

  return snapshot;
}

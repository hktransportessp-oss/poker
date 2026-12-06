import { useEffect, useState, useCallback } from 'react';
import { API_BASE } from '../constants.js';

/** Saldo da carteira (fora da mesa): busca ao abrir e acompanha as mensagens `wallet` do servidor. */
export default function useWallet(ws) {
  const [wallet, setWallet] = useState(null);
  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE}/api/me`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken') }) });
      const d = await r.json();
      if (typeof d.chips === 'number') setWallet(d.chips);
    } catch { /* mantém o último valor */ }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!ws) return undefined;
    const onMsg = (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.type === 'wallet' && typeof d.chips === 'number') setWallet(d.chips);
        else if (d.type === 'sitInSuccess' || (d.type === 'error' && d.code === 'lobby_not_found')) refresh();
      } catch { /* ignora */ }
    };
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  }, [ws, refresh]);
  return wallet;
}

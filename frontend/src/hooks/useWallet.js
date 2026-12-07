import { useEffect, useState, useCallback } from 'react';
import { API_BASE } from '../constants.js';

/**
 * Saldos disponíveis fora da mesa: { training, purchased } (número ou null).
 * Busca ao abrir e acompanha as mensagens `wallet` do servidor (que dizem de qual carteira vêm).
 */
export default function useWallet(ws) {
  const [balances, setBalances] = useState({ training: null, purchased: null });
  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE}/api/wallets`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken') }) });
      const d = await r.json();
      setBalances((b) => ({
        training: typeof d.training?.available === 'number' ? d.training.available : b.training,
        purchased: typeof d.purchased?.available === 'number' ? d.purchased.available : (d.purchased?.enabled ? b.purchased : null),
      }));
    } catch { /* mantém o último valor */ }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!ws) return undefined;
    const onMsg = (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.type === 'wallet' && typeof d.chips === 'number') setBalances((b) => ({ ...b, [d.wallet === 'purchased' ? 'purchased' : 'training']: d.chips }));
        else if (d.type === 'sitInSuccess' || (d.type === 'error' && d.code === 'lobby_not_found')) refresh();
      } catch { /* ignora */ }
    };
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  }, [ws, refresh]);
  return balances;
}

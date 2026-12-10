// A mesa só aceita jogadas depois que o estado foi sincronizado com o servidor (após conectar ou reconectar).
let synced = true;
const listeners = new Set();
export const isSynced = () => synced;
export function setSynced(v) { if (synced !== v) { synced = v; listeners.forEach((fn) => fn(v)); } }
export const onSynced = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

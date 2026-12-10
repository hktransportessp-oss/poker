// Identificador aleatório deste navegador (não é dado pessoal: não diz nada sobre a pessoa nem o aparelho).
// Serve para a casa perceber várias contas no mesmo aparelho e impedir que sentem juntas numa mesa paga.
export function deviceId() {
  try {
    let id = localStorage.getItem('pokerDevice');
    if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
      id = (crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);
      localStorage.setItem('pokerDevice', id);
    }
    return id;
  } catch { return ''; }
}

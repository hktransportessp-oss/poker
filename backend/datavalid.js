// Cliente do Datavalid (Serpro) — SOMENTE no backend. Credenciais vêm de variáveis de ambiente.
// Nunca registra CPF, nome, nascimento nem o corpo da resposta: só o desfecho e o código HTTP.
//
// Pedido (documentação do Datavalid v5): POST .../v5/pessoa-fisica/validacao com
//   { privacidade: { rfb: { id_template } }, cpf, validacao: { nome, data_nascimento: 'AAAA-MM-DD' } }
// A resposta traz, por campo, se confere (data_nascimento: true/false) e a similaridade do nome (0 a 1).
// ATENÇÃO: o formato exato da resposta precisa ser conferido no sandbox oficial; qualquer resposta que
// não seja reconhecida vira "inconclusiva" (cadastro fica pendente), nunca aprovada.

export const DEFAULT_TOKEN_URL = 'https://gateway.apiserpro.serpro.gov.br/token';

export function datavalidConfig(env = process.env) {
  const url = (env.DATAVALID_URL || '').trim();
  const bearer = (env.DATAVALID_BEARER || '').trim();
  const key = (env.DATAVALID_CONSUMER_KEY || '').trim();
  const secret = (env.DATAVALID_CONSUMER_SECRET || '').trim();
  return {
    url,
    bearer,
    key,
    secret,
    tokenUrl: (env.DATAVALID_TOKEN_URL || DEFAULT_TOKEN_URL).trim(),
    templateId: (env.DATAVALID_RFB_TEMPLATE_ID || '').trim(),
    nameMin: Number(env.DATAVALID_NAME_MIN ?? 0.9),
    timeoutMs: Number(env.DATAVALID_TIMEOUT_MS ?? 8000),
    configured: !!url && (!!bearer || (!!key && !!secret)),
  };
}

const first = (...vals) => vals.find((v) => v !== undefined && v !== null);

/** Interpreta a resposta 200 do Datavalid. confirmed | divergent | inconclusive. */
export function interpretResponse(body, { nameMin = 0.9 } = {}) {
  if (!body || typeof body !== 'object') return { outcome: 'inconclusive', reason: 'unparseable' };
  const root = body.validacao && typeof body.validacao === 'object' ? body.validacao : body;
  const rfb = root.rfb && typeof root.rfb === 'object' ? root.rfb : root;
  const exists = first(rfb.cpf_disponivel, rfb.rfb_existe, rfb.cpf_existe, body.cpf_disponivel, body.rfb_existe);
  if (exists === false) return { outcome: 'divergent', reason: 'cpf_not_found' };
  const birth = rfb.data_nascimento;
  const nameFlag = rfb.nome;
  const sim = rfb.nome_similaridade;
  if (typeof birth !== 'boolean' || (typeof sim !== 'number' && typeof nameFlag !== 'boolean')) {
    return { outcome: 'inconclusive', reason: 'unparseable' };
  }
  const nameOk = typeof sim === 'number' ? sim >= nameMin : nameFlag === true;
  return birth && nameOk ? { outcome: 'confirmed' } : { outcome: 'divergent', reason: birth ? 'name' : 'birth_date' };
}

let tokenCache = { token: null, exp: 0 };
export function resetTokenCache() { tokenCache = { token: null, exp: 0 }; }

async function getToken(cfg, fetchImpl) {
  if (cfg.bearer) return cfg.bearer;
  if (tokenCache.token && Date.now() < tokenCache.exp - 30_000) return tokenCache.token;
  const basic = Buffer.from(`${cfg.key}:${cfg.secret}`).toString('base64');
  const res = await fetchImpl(cfg.tokenUrl, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(cfg.timeoutMs),
  });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('auth'), { code: 'auth_error' });
  if (!res.ok) throw Object.assign(new Error('token'), { code: 'unavailable' });
  const j = await res.json().catch(() => null);
  const token = j?.access_token;
  if (!token) throw Object.assign(new Error('token'), { code: 'auth_error' });
  tokenCache = { token, exp: Date.now() + (Number(j.expires_in) || 3000) * 1000 };
  return token;
}

/** Consulta o Datavalid. Nunca lança: falha de rede, credencial ou resposta estranha = 'inconclusive'. */
export async function verifyIdentity({ cpf, name, birthDate }, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = datavalidConfig(env);
  if (!cfg.configured) return { outcome: 'inconclusive', reason: 'not_configured' };
  try {
    const token = await getToken(cfg, fetchImpl);
    const body = { cpf, validacao: { nome: name, data_nascimento: birthDate } };
    if (cfg.templateId) body.privacidade = { rfb: { id_template: cfg.templateId } };
    const res = await fetchImpl(cfg.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
    if (res.status === 401 || res.status === 403) { resetTokenCache(); return { outcome: 'inconclusive', reason: 'auth_error', httpStatus: res.status }; }
    if (res.status === 429 || res.status >= 500) return { outcome: 'inconclusive', reason: 'unavailable', httpStatus: res.status };
    if (!res.ok) return { outcome: 'inconclusive', reason: 'rejected_request', httpStatus: res.status };
    const json = await res.json().catch(() => null);
    return { ...interpretResponse(json, { nameMin: cfg.nameMin }), httpStatus: 200 };
  } catch (e) {
    return { outcome: 'inconclusive', reason: e?.code || 'unavailable' };
  }
}

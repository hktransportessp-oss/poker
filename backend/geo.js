// backend/geo.js — localização aproximada (cidade, estado, país) pelos cabeçalhos da Cloudflare.
//
// Só vale quando a requisição chegou por um proxy confiável:
//   - a conexão veio direto de um endereço da Cloudflare; ou
//   - veio de um proxy local confiável (Nginx, TRUSTED_PROXIES) e o endereço anterior a ele é da Cloudflare.
// Liga com GEO_SOURCE=cloudflare. Sem isso, ou sem o cabeçalho, devolve null ("Localização indisponível").
// Não guarda IP nem coordenadas: só cidade, estado e país que a Cloudflare informa.
import net from 'node:net';

// Faixas publicadas pela Cloudflare (https://www.cloudflare.com/ips/). Atualize por CF_IP_RANGES se mudarem.
const CF_DEFAULT = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
  '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
];

function blockList(cidrs) {
  const bl = new net.BlockList();
  for (const c of cidrs) {
    const [addr, bits] = c.trim().split('/');
    if (!addr) continue;
    const type = net.isIPv6(addr) ? 'ipv6' : 'ipv4';
    try { bits ? bl.addSubnet(addr, Number(bits), type) : bl.addAddress(addr, type); } catch { /* faixa inválida ignorada */ }
  }
  return bl;
}
const clean = (ip) => String(ip || '').trim().replace(/^::ffff:/, '');
const has = (bl, ip) => { const a = clean(ip); if (!a) return false; return bl.check(a, net.isIPv6(a) ? 'ipv6' : 'ipv4'); };

export function geoConfig(env = process.env) {
  return {
    enabled: env.GEO_SOURCE === 'cloudflare',
    cf: blockList(env.CF_IP_RANGES ? env.CF_IP_RANGES.split(',') : CF_DEFAULT),
    proxies: blockList((env.TRUSTED_PROXIES || '127.0.0.1/32,::1/128').split(',')),
  };
}
let cfg = geoConfig();
export const reloadGeo = (env = process.env) => { cfg = geoConfig(env); };

/** A requisição passou pela Cloudflare (e, se houver, por um proxy local confiável)? */
export function fromCloudflare(req, c = cfg) {
  const peer = req?.socket?.remoteAddress;
  if (has(c.cf, peer)) return true;
  if (!has(c.proxies, peer)) return false;
  const xff = String(req?.headers?.['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return xff.length > 0 && has(c.cf, xff.at(-1));
}

const txt = (v, max) => {
  if (typeof v !== 'string' || !v) return null;
  let s = v;
  try { s = decodeURIComponent(v); } catch { /* já estava decodificado */ }
  s = s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
  return s || null;
};

/** { city, region, regionCode, country } ou null. */
export function approxLocation(req, c = cfg) {
  if (!c.enabled || !fromCloudflare(req, c)) return null;
  const h = req.headers || {};
  const country = txt(h['cf-ipcountry'], 2);
  const out = { city: txt(h['cf-ipcity'], 80), region: txt(h['cf-region'], 80), regionCode: txt(h['cf-region-code'], 8), country: country && !['XX', 'T1'].includes(country) ? country.toUpperCase() : null };
  return out.city || out.region || out.country ? out : null;
}

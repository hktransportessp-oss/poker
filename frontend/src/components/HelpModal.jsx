import React from 'react';
import { BRAND_NAME, SUPPORT_EMAIL, SUPPORT_URL } from '../brand.js';

const ISSUES_URL = SUPPORT_URL || 'https://github.com/hktransportessp-oss/poker/issues/new';

/** Regras básicas do beta e caminho para reportar problemas. */
export default function HelpModal({ onClose }) {
  const mail = SUPPORT_EMAIL
    ? `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`[${BRAND_NAME}] Problema`)}&body=${encodeURIComponent('Descreva o que aconteceu, em qual mesa e a hora aproximada:\n\n')}`
    : null;
  return (
    <div className="fixed inset-0 z-[3100] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-2xl p-5" style={{ background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-bold text-lg" style={{ fontFamily: 'var(--font-display)' }}>Regras e ajuda</h2>
          <button onClick={onClose} aria-label="Fechar" className="stage-btn px-3 rounded-lg" style={{ color: 'var(--accent)' }}>✕</button>
        </div>
        <div className="space-y-3 text-sm leading-relaxed">
          <p><b>Beta fechado com fichas virtuais.</b> As fichas não têm valor em dinheiro, não podem ser compradas, vendidas ou sacadas.</p>
          <div>
            <b>Como se joga (Texas Hold'em)</b>
            <ul className="list-disc pl-5 mt-1 space-y-1" style={{ color: 'var(--text-muted)' }}>
              <li>Cada jogador recebe 2 cartas; 5 cartas comunitárias saem na mesa (flop, turn e river).</li>
              <li>Vence a melhor combinação de 5 cartas entre as suas 2 e as da mesa, ou o último que não desistiu.</li>
              <li>Na sua vez: <b>Desistir</b>, <b>Passar</b> (sem aposta pendente) ou <b>Pagar</b>, <b>Aumentar</b> ou <b>All-in</b>.</li>
              <li>Você tem 20 segundos por jogada; se o tempo acabar, o servidor passa (ou desiste se houver aposta).</li>
              <li>Quem fica sem fichas e não pode cobrir uma aposta vai <b>all-in</b>; as sobras formam potes laterais.</li>
              <li><b>Mesa Cash:</b> você entra com um valor fixo (descontado do seu saldo) e leva de volta o que tiver ao sair.</li>
              <li><b>Torneio:</b> inscrição grátis, todos começam com as mesmas fichas, os blinds sobem por nível e a classificação final sai ao fim.</li>
            </ul>
          </div>
          <div>
            <b>Conexão</b>
            <p style={{ color: 'var(--text-muted)' }}>Se a internet cair, o jogo tenta reconectar sozinho e guarda o seu lugar por cerca de 1 minuto. Se for a sua vez e você estiver fora, o servidor joga por você (passa ou desiste).</p>
          </div>
          <div>
            <b>Respeito e fair play</b>
            <p style={{ color: 'var(--text-muted)' }}>Uma conta por pessoa. Combinar jogadas com outros (conluio) ou usar programas que jogam por você leva ao bloqueio da conta.</p>
          </div>
          <div className="rounded-xl p-3" style={{ background: 'var(--accent-soft)', border: '1px solid var(--panel-border)' }}>
            <b>Reportar um problema</b>
            <p className="mt-1" style={{ color: 'var(--text-muted)' }}>Conte o que aconteceu, em qual mesa e a hora aproximada.</p>
            <div className="flex flex-wrap gap-2 mt-2">
              <a href={ISSUES_URL} target="_blank" rel="noreferrer" className="stage-btn inline-flex items-center px-4 rounded-lg font-semibold" style={{ background: 'var(--button-primary)', color: '#10131c' }}>Abrir relato</a>
              {mail && <a href={mail} className="stage-btn inline-flex items-center px-4 rounded-lg" style={{ border: '1px solid var(--panel-border)', color: 'var(--accent)' }}>Enviar e-mail</a>}
              <span className="inline-flex items-center text-xs" style={{ color: 'var(--text-muted)' }}>Ou fale com o administrador do clube.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

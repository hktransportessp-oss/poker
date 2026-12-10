// Páginas informativas da home: Termos de uso, Política de privacidade e Jogo responsável.
// Texto inicial para as fichas virtuais de hoje. Revise com um advogado antes de operar com dinheiro real.
import React, { useEffect } from 'react';
import { BRAND_NAME, SUPPORT_EMAIL, SUPPORT_URL } from '../brand.js';

const CONTACT = SUPPORT_EMAIL || SUPPORT_URL || 'o contato do clube informado no site';

const PAGES = {
  termos: {
    title: 'Termos de uso',
    body: [
      ['O que é', `${BRAND_NAME} é um clube de Texas Hold’em com fichas virtuais de demonstração. As fichas não têm valor em dinheiro, não podem ser compradas, vendidas, trocadas ou sacadas.`],
      ['Quem pode jogar', 'Somente maiores de 18 anos. Podemos pedir a data de nascimento e, quando configurado, dados cadastrais para conferir a idade. Contas com dados incorretos podem ser bloqueadas.'],
      ['Sua conta', 'Você é responsável pela senha e por tudo o que acontece na sua conta. Uma pessoa, uma conta. Não compartilhe a conta nem use programas automáticos para jogar no seu lugar.'],
      ['Regras de convivência', 'Não é permitido combinar jogadas com outros jogadores (conluio), explorar falhas do sistema, ofender outros jogadores ou usar o chat para spam. Podemos advertir, limitar ou bloquear contas e ajustar fichas em caso de abuso.'],
      ['Mesas de treino', 'Nas mesas de treino, com fichas de demonstração, alguns adversários podem ser controlados pelo sistema. Mãos de treino não contam para o ranking competitivo. Mesas com valor e torneios nunca têm adversários controlados pelo sistema.'],
      ['Disponibilidade', 'O serviço pode ficar fora do ar para manutenção. Quando possível, avisamos antes e as mãos em andamento são concluídas. Podemos alterar estes termos; a versão em vigor é a publicada nesta página.'],
      ['Contato', `Dúvidas ou pedidos: ${CONTACT}.`],
    ],
  },
  privacidade: {
    title: 'Política de privacidade',
    body: [
      ['Dados que usamos', 'Nome de usuário, senha (guardada apenas em forma protegida, nunca em texto), saldo e histórico de fichas, mãos jogadas e mensagens. No cadastro completo, também: nome completo, CPF, data de nascimento, e-mail, celular, endereço, profissão (opcional), a declaração de pessoa politicamente exposta, fotos do documento e uma selfie, além de IP e identificador do aparelho usados no acesso.'],
      ['Para que usamos', 'Para criar e proteger a sua conta, conferir identidade e maioridade, cumprir obrigações legais (inclusive de prevenção à lavagem de dinheiro), pagar saques só ao titular, fazer o jogo funcionar, evitar fraudes e contas duplicadas e atender pedidos de suporte. Mensagens de promoção só com a sua autorização.'],
      ['O que aparece para outros jogadores', 'Seu nome de usuário e seu retrato no jogo e no ranking. CPF, data de nascimento e senha nunca aparecem para outros jogadores.'],
      ['Compartilhamento', 'Não vendemos seus dados. Dados cadastrais só são enviados a um serviço de conferência quando você os informa e o clube tiver essa verificação ativada, e somente para essa conferência.'],
      ['Seus direitos (LGPD)', `Você pode pedir acesso, correção ou exclusão dos seus dados e saber como são tratados. Escreva para ${CONTACT}.`],
      ['Guarda e segurança', 'Os dados ficam em servidor do clube com acesso restrito. As fotos do documento e a selfie ficam cifradas e só a equipe de verificação as vê. Mantemos registros de movimentação de fichas e de ações administrativas pelo prazo exigido em lei e, depois, apagamos ou anonimizamos.'],
    ],
  },
  jogo: {
    title: 'Jogo responsável',
    body: [
      ['Aqui é diversão', 'As fichas são virtuais e sem valor em dinheiro. O objetivo é jogar, treinar e se divertir. Proibido para menores de 18 anos.'],
      ['Cuide do seu tempo', 'Defina quanto tempo quer jogar antes de começar e faça pausas. Se o jogo estiver atrapalhando estudos, trabalho, sono ou relações, pare e converse com alguém de confiança.'],
      ['Sinais de alerta', 'Jogar para fugir de problemas, esconder o tempo que passa jogando, ficar irritado quando precisa parar ou sentir que perdeu o controle.'],
      ['Precisa conversar?', 'No Brasil, o CVV atende gratuitamente pelo telefone 188, 24 horas, e os CAPS do SUS oferecem acompanhamento. Procure ajuda se sentir que perdeu o controle.'],
      ['Peça uma pausa', `Se quiser bloquear a sua conta por um tempo, escreva para ${CONTACT}.`],
    ],
  },
};

export default function LegalModal({ page, onClose }) {
  const p = PAGES[page];
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  if (!p) return null;
  return (
    <div className="arena-auth" role="dialog" aria-modal="true" aria-label={p.title} data-testid="legal-modal">
      <button type="button" className="arena-auth-close" onClick={onClose} aria-label="Fechar">×</button>
      <div className="arena-page">
        <h2>{p.title}</h2>
        {p.body.map(([h, t]) => (<section key={h}><h3>{h}</h3><p>{t}</p></section>))}
        <p className="arena-page-note">Versão inicial de dezembro de 2026, para fichas virtuais. Não substitui orientação jurídica.</p>
        <button type="button" className="cap cap-cream" onClick={onClose}>Fechar</button>
      </div>
    </div>
  );
}

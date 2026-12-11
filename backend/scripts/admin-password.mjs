// Recuperação do acesso do administrador: grava a senha de ADMIN_PASSWORD na conta ADMIN_USERNAME.
// Uso no servidor (lê o mesmo arquivo de configuração do serviço):
//   sudo bash -c 'set -a; . /etc/poker.env; set +a; cd /srv/submundo/current/backend && node scripts/admin-password.mjs'
//   sudo systemctl restart poker   # zera o bloqueio por senhas erradas (fica na memória)
// A senha nunca aparece na tela nem no histórico.
const { resetAdminPassword } = await import('../auth.js');
const r = resetAdminPassword();
if (r.error) { console.error(`Não mudou nada: ${r.error}`); process.exit(1); }
console.log(r.created
  ? `Conta de administrador criada: ${r.username}. Entre com a senha do ADMIN_PASSWORD.`
  : `Senha do administrador "${r.username}" atualizada com a do ADMIN_PASSWORD. Sessões antigas encerradas.`);
console.log('Agora reinicie o serviço (sudo systemctl restart poker) para zerar o bloqueio de 15 minutos por senhas erradas.');

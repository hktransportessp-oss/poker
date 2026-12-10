// Mensagens dos erros de cadastro (usadas na criação de conta e em Meu cadastro).
export const REG_ERRORS = {
  invalid_username: 'Use 3 a 15 letras, números ou _.', username_taken: 'Esse nome de usuário já está em uso.',
  invalid_password: 'A senha deve ter entre 8 e 128 caracteres.', password_mismatch: 'As senhas não são iguais.',
  invalid_email: 'Confira o e-mail.', email_taken: 'Este e-mail já tem conta. Entre com ela ou use outro.',
  invalid_phone: 'Informe um celular com DDD, por exemplo (11) 98765-4321.', phone_taken: 'Este celular já tem conta.',
  invalid_full_name: 'Informe nome e sobrenome, como no documento.', invalid_cpf: 'CPF inválido. Confira os 11 dígitos.',
  cpf_taken: 'Este CPF já tem conta. Cada pessoa pode ter uma só.',
  invalid_birth_date: 'Data de nascimento inválida.', future_birth_date: 'A data não pode estar no futuro.',
  underage: 'É preciso ter 18 anos completos.',
  invalid_cep: 'CEP inválido.', invalid_street: 'Informe a rua.', invalid_number: 'Informe o número (ou S/N).',
  invalid_district: 'Informe o bairro.', invalid_city: 'Informe a cidade.', invalid_uf: 'Escolha o estado.',
  must_be_adult: 'Confirme que tem 18 anos ou mais.', terms_required: 'É preciso aceitar os Termos de Uso.',
  privacy_required: 'É preciso aceitar a Política de Privacidade.', responsible_required: 'Confirme que leu as regras de jogo responsável.',
  pep_required: 'Responda se você é pessoa politicamente exposta.', pep_detail_required: 'Informe o cargo ou a relação.',
};

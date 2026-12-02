# Autorizar o Gmail para recuperação de senha

Este projeto usa a Gmail API para enviar mensagens de recuperação. A autorização concede o escopo `gmail.send`, que permite enviar mensagens em nome do Gmail escolhido; o projeto não solicita acesso para ler sua caixa de entrada.

## Configuração no Google Cloud

1. Abra o Google Cloud Console e selecione ou crie um projeto.
2. Em **APIs e serviços > Biblioteca**, ative **Gmail API**.
3. Em **Google Auth Platform**, configure a tela de consentimento OAuth. Enquanto o app estiver em teste, adicione a conta remetente em **Test users**.
4. Em **Clientes**, crie um cliente OAuth do tipo **App para computador (Desktop app)** e copie o ID e o segredo do cliente. O fluxo usa PKCE e envia o segredo do cliente no intercâmbio de tokens.
5. No `.env` local (nunca no Git), preencha:

```env
GOOGLE_OAUTH_CLIENT_ID=seu-client-id
GOOGLE_OAUTH_CLIENT_SECRET=seu-client-secret
GOOGLE_OAUTH_EMAIL=seu-email@gmail.com
MAIL_FROM="Martins Importadora <seu-email@gmail.com>"
```

6. No terminal, na pasta do projeto, rode:

```bash
npm run setup:gmail
```

7. Abra o endereço impresso no terminal, entre na conta remetente e aceite a autorização. O retorno acontece por um endereço loopback local. O script grava `GOOGLE_OAUTH_REFRESH_TOKEN` no `.env` e nunca o mostra no terminal.
8. Valide a configuração sem enviar mensagem:

```bash
npm run check:email
```

Depois disso, teste **Esqueci minha senha** com uma conta que você controla. Não compartilhe o `.env` nem o refresh token.

## Observações

- O botão “Entrar com Google” para os usuários do sistema é outro recurso; esta configuração autoriza somente o Gmail que envia os e-mails de recuperação.
- Enquanto a tela OAuth estiver em modo **Testing**, tokens de autorização com escopos do Gmail podem expirar em sete dias. Para uso contínuo, configure o consentimento de produção e conclua a verificação OAuth exigida pelo Google para o escopo sensível `gmail.send`.
- Não adicione `https://mail.google.com/`: ele dá acesso muito mais amplo à caixa do Gmail e não é necessário para apenas enviar mensagens.
- Se revogar a autorização, trocar o cliente OAuth ou o refresh token deixar de funcionar, rode novamente `npm run setup:gmail`.

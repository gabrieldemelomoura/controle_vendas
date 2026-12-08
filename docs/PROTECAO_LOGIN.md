# Proteção adaptativa do login

## Controles implementados

- Limite de tentativas HTTP de login por IP: 30 em 15 minutos.
- Avaliação local de sinais de risco antes da consulta ao usuário e do `bcrypt.compare`.
- CAPTCHA Cloudflare Turnstile obrigatório para risco médio quando configurado.
- Risco alto ou honeypot preenchido é recusado antes de acessar o banco e o bcrypt.
- Máximo de 20 autenticações simultâneas por processo; excesso recebe `429` e pode tentar novamente em alguns segundos.
- Identificador de aparelho aleatório, assinado com `SESSION_SECRET`, `HttpOnly`, `SameSite=Lax` e `Secure` em produção. Ele é emitido somente após um login bem-sucedido e não usa fingerprint de hardware.
- Falhas de senha são contadas por até 15 minutos usando chaves HMAC; os e-mails não ficam guardados em claro no serviço de risco.
- Usuário inexistente, senha incorreta e usuário inativo recebem a mesma mensagem.
- Senhas acima de 72 bytes são rejeitadas antes do bcrypt, de acordo com o limite usado no cadastro.

## Sinais e escalonamento

O serviço considera tentativas recentes do IP, falhas recentes do identificador informado, cookie de aparelho assinado, sinais básicos do navegador (`User-Agent` e `Sec-Fetch-Site`) e um campo honeypot escondido.

- **Baixo:** prossegue para autenticação normal.
- **Médio:** solicita Turnstile e valida o token no servidor antes de consultar a conta ou executar bcrypt.
- **Alto:** rejeita a solicitação antes dessas operações.

Esses sinais são heurísticas e podem ser falsificados. O cookie apenas indica que um navegador já concluiu um login com sucesso; não substitui senha, MFA ou uma sessão autenticada.

## Configuração do Turnstile

Crie um widget no Cloudflare Turnstile e inclua no `.env` local:

```env
TURNSTILE_SITE_KEY=chave_publica_do_widget
TURNSTILE_SECRET_KEY=segredo_privado_do_widget
TURNSTILE_EXPECTED_HOSTNAME=seu-dominio.com.br
```

A site key é usada no HTML; a secret key deve ficar somente no servidor e nunca deve ser enviada ao navegador ou ao Git. `TURNSTILE_EXPECTED_HOSTNAME` é opcional para desenvolvimento local e recomendado em produção. Em produção, uma tentativa de risco médio não é aceita enquanto o serviço não estiver configurado. Para desenvolvimento, o CAPTCHA adaptativo fica desativado sem essas chaves.

O widget sozinho não basta: o token precisa ser validado no endpoint Siteverify no servidor, e a ação e, quando configurado, o hostname são conferidos. Tokens inválidos, expirados, repetidos ou falhas de rede não liberam a tentativa.

## Limites operacionais

Os contadores de risco e de concorrência são mantidos em memória neste processo. Reiniciar o servidor limpa esses contadores; vários processos ou instâncias não compartilham o estado. Antes de escalar horizontalmente, mova os contadores para Redis ou um armazenamento compartilhado com limites e TTL.

Um ataque volumétrico de 10 mil origens não pode ser garantidamente contido apenas pelo Express. Em produção, coloque o sistema atrás de um WAF/CDN e configure regras de rate limit/challenge na borda. O limite local e o CAPTCHA adaptativo são camadas adicionais, não substituem proteção de rede, monitoramento ou capacidade de infraestrutura.

Também não é possível determinar com segurança se uma senha válida pertence a outro site. O sistema verifica somente o hash local e não envia senhas a terceiros para compará-las.

## Cadastro sob aprovação administrativa

Novos cadastros são criados inativos e com `status_aprovacao = 'pendente'`; o cadastro não abre sessão. Em produção, a criação também exige Turnstile e há limite dedicado de cinco envios por IP por hora. A tabela de solicitações é a fonte de verdade; o aviso por e-mail é apenas uma notificação.

O administrador precisa estar autenticado e enviar uma ação POST protegida por CSRF para aprovar ou rejeitar. Não existe link que aprove a conta automaticamente. Os destinatários são definidos no servidor em `ADMIN_NOTIFICATION_EMAIL` e podem ser separados por vírgula; eles nunca vêm de URL, formulário ou navegador. O administrador deve confirmar a identidade do solicitante por um canal confiável antes de aprovar.

Para ativar o recurso no banco, execute uma vez `mvc/database/migrations/005_user_signup_approval.sql` no schema `controle_vendas`. A migration mantém as contas atuais com estado aprovado. Configure `ADMIN_NOTIFICATION_EMAIL` no `.env` local; para receber os avisos, o OAuth Gmail de envio já usado na recuperação de senha também precisa estar configurado. Se o envio falhar, o cadastro continua sem acesso e pode ser revisado pela fila em `/admin/usuarios`.

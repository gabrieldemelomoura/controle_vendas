# Relatório do Sistema de Controle de Vendas

**Data:** 07/12/2026 | **Projeto:** Martins Importadora

> Retrato do código examinado nesta data; itens planejados não são funcionalidades prontas.

## 1. PRD — Produto

### Objetivo
Centralizar vendas de marketplaces, faturamento, valores líquidos, custos, desempenho de produtos e alertas de queda.

### Perfis
- Visitante: login, cadastro e recuperação de senha.
- Usuário autenticado: dashboard, produtos, vendas, relatórios, alertas e contas.
- Administrador: além das áreas comuns, administra usuários, configura alertas e inicia OAuth do Mercado Livre.
- Backend: sincroniza informações sem expor credenciais ao navegador.

### Entregue no código
Autenticação bcrypt, sessão, cadastro, recuperação via Gmail OAuth, logout, invalidação de sessão em alteração de senha/inativação, administração de usuários, dashboard com métricas/gráfico/rankings, CRUD de produtos, vendas paginadas/detalhe, relatório comparativo, alertas e histórico, OAuth do Mercado Livre com state e tokens cifrados, CAPTCHA adaptativo/Turnstile e dados demonstrativos apenas em desenvolvimento.

### Planejado/incompleto
Importação completa de anúncios/pedidos do Mercado Livre; reconciliação de taxas, frete, impostos, custos, cancelamentos e devoluções; conectores Shopee/Amazon; estoque; despesas, vencimentos, compras, categorias, DRE; domínio HTTPS/deploy/monitoramento; isolamento multiempresa. O fluxo de recuperação consulta o identificador na coluna usuario; formalizar e-mail como dado separado antes de depender de endereços diferentes do login.

### Requisitos não funcionais
Segredos no servidor; validação backend; SQL parametrizado; autorização por papel; logs sem credenciais; backup/restauração; sessão e rate limits persistentes em produção; interface responsiva em português.

## 2. TRD — Técnica

Node.js/CommonJS, Express 5, EJS, MVC, MariaDB/MySQL via mysql2/promise, bcryptjs, express-session, CSRF, express-rate-limit, Turnstile, Gmail OAuth e AES-GCM para tokens. Controllers: mvc/controllers; models: mvc/model; views: mvc/views; serviços: mvc/services; migrações: mvc/database/migrations; testes: tests.

Fluxo: parser/sessão/CSRF → autenticação/autorização → controller valida → model executa SQL parametrizado → view EJS ou redirect.

Pendências de produção: substituir MemoryStore por sessão persistente; rate limit compartilhado em múltiplas instâncias; HTTPS/domínio/cookies seguros/proxy/callback OAuth; privilégios mínimos do usuário MariaDB; migrações controladas e restauração testada; monitoramento; sincronização idempotente e retomável.

## 3. Fluxo do usuário — telas na ordem

1. / redireciona para login.
2. /login: identificação/senha; Turnstile pode aparecer conforme risco.
3. /cadastro: criar conta.
4. /recuperar-senha: solicitar redefinição sem revelar existência da conta.
5. E-mail com link/token temporário.
6. /redefinir-senha: validar token e trocar senha, invalidando sessões antigas.
7. Login válido → /home.
8. Sidebar: /home dashboard; /produto catálogo; /produto/novo e /produto/:id/editar; /venda lista; /venda/:id detalhe; /relatorios comparação/alertas/histórico; /contas conexões.
9. Admin: /admin/configuracoes/alertas e /admin/usuarios.
10. /integracoes/mercadolivre/conectar → provedor OAuth → callback.
11. /estoque, /anuncios e /financeiro com subpáginas: telas informativas, ainda não operacionais.
12. Sair: POST /logout com CSRF e encerramento da sessão.

## 4. Esquema e acesso ao banco

A tabela usuarios preexistia; migrations 001–004 adicionam as demais.

| Tabela | Conteúdo e acesso |
|---|---|
| usuarios | Identidade/hash/perfil/status. Backend autentica; só admin lista usuários. Hash não é exibido. |
| tokens_redefinicao_senha | Hash/expiração/consumo. Somente backend. |
| marketplace_contas | Seller, estado e tokens cifrados. Logados veem metadados; admin conecta; tokens ficam no servidor. |
| produtos | SKU, nome, custo, status. Todos os logados. |
| anuncios | Anúncios externos e vínculo com produto/conta. Backend planejado. |
| vendas | Pedido, status, datas e valores. Todos os logados. |
| venda_itens | Itens, quantidade, preço e snapshots. Backend e dados apresentados aos logados. |
| venda_lancamentos | Taxas/frete/impostos. Backend; integração ainda incompleta. |
| integracao_eventos | Eventos, deduplicação, tentativas. Backend. |
| integracao_sincronizacoes | Cursor, situação, datas e erros. Backend. |
| configuracoes_alerta_vendas | Limites globais. Admin altera; backend aplica. |
| alertas_vendas | Snapshot/estado/autoria. Logados consultam/atualizam na análise. |

Conta tem anúncios/vendas/eventos/sincronizações; venda tem itens/lançamentos; itens e anúncios podem referenciar produtos; token de recuperação referencia usuário; alerta referencia produto. Produtos e vendas são compartilhados entre todos os usuários autenticados. Não existe tenant/empresa nas consultas.

## 5. Plano de implementação

1. Confirmar migrations, política de cadastro, e-mail de recuperação, privilégios mínimos de banco e backup/restore.
2. Hardening de produção: HTTPS, domínio, store persistente de sessão, rate limit compartilhado, logs e monitoramento.
3. Concluir Mercado Livre: importar anúncios/pedidos, paginação, idempotência, retries, reconciliação e comparação com pedidos reais.
4. Validar indicadores financeiros contra custos, taxas, frete, devoluções e relatórios da plataforma.
5. Implementar estoque e movimentações.
6. Implementar anúncios, despesas, vencimentos, compras, categorias e DRE.
7. Conectores Shopee e Amazon.
8. Homologação, pentest, deploy/rollback, backups, manual e treinamento.

## 6. Regras de IA

IA não está implementada. Se for adicionada: chave só no servidor; browser conversa com backend próprio; sem acesso direto a SQL/shell/arquivos/admin/API do marketplace; apenas ferramentas de leitura allowlist com escopo e limites; escrita continua sujeita à validação, autorização e confirmação humana; texto externo é dado não confiável e instruções embutidas não são executadas; minimizar dados pessoais; rate-limit, teto de custo, timeout, validação de saída e auditoria sem segredos. Nunca executar código/SQL arbitrário gerado pelo modelo nem permitir que a IA aumente privilégios.

## 7. Auditoria de chaves e entradas

Não encontrei código, dependência ou variável de IA. Busca por padrões conhecidos de chaves OpenAI/Google e chave privada nos arquivos versionados não achou ocorrências. .env existe localmente, é ignorado e não está no índice Git; seus valores não foram lidos/impressos. O código carrega segredos do ambiente e cifra tokens do marketplace com AES-GCM.

Não encontrei eval, Function, child_process, execSync ou spawn na aplicação; assim, não foi detectado caminho que execute entrada como comando do sistema. Nem todo body/query é necessariamente string: JSON pode conter objetos, arrays e números.

Controles: middleware global valida body, query e params antes dos controllers; aceita apenas objeto plano cujos campos sejam strings e rejeita arrays, objetos aninhados e valores JSON não textuais. Senha é checada como string antes do bcrypt; produto é normalizado/validado; datas/status/períodos/canais são restritos; SQL usa placeholders; EJS escapa saída por padrão; escrita usa CSRF.

Próximos ajustes: validar IDs de produto como inteiros positivos em edição/inativação/reativação (hoje são parametrizados e não viram SQL); impor limites específicos de tamanho por campo; aplicar rate limit persistente em rotas públicas sensíveis; nunca usar HTML dinâmico não confiável no frontend. SQL parametrizado impede valores de virarem sintaxe SQL nas consultas revistas.

## 8. Segurança e testes

Rotas internas exigem sessão; administração exige papel admin; login revalida estado ativo/versão da sessão; CSRF, rate limit, Turnstile adaptativo e hash de senha estão presentes. Tokens de reset são hash; OAuth valida state e evita logar tokens/códigos. Atenção: MemoryStore e rate limits em memória são pendências para produção; os dados são compartilhados entre os usuários.

Verificações: npm test = 70 aprovados, 0 falhas; git diff --check = sem erro. Revisão estática local, sem pentest externo, scanner especializado, auditoria remota do GitHub ou teste de rede/banco. Não certifica a infraestrutura.

## 9. Recomendações imediatas
Decidir se haverá uma ou várias empresas isoladas; concluir e reconciliar Mercado Livre; endurecer tipos/tamanhos/IDs; preparar HTTPS, sessão e rate limit persistentes; formalizar e-mail de recuperação; só então planejar IA sob as regras acima.

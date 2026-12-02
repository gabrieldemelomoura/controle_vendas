const test = require("node:test");
const assert = require("node:assert/strict");
const EmailService = require("../mvc/services/EmailService");

const chaves = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REFRESH_TOKEN", "MAIL_FROM", "GOOGLE_OAUTH_EMAIL"];

function configurarEnv(valores = {}) {
    const anteriores = Object.fromEntries(chaves.map((chave) => [chave, process.env[chave]]));
    for (const chave of chaves) delete process.env[chave];
    Object.assign(process.env, valores);
    return () => {
        for (const chave of chaves) {
            if (anteriores[chave] === undefined) delete process.env[chave];
            else process.env[chave] = anteriores[chave];
        }
    };
}

function resposta(status, body) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("valida OAuth sem enviar e-mail", async () => {
    const restaurar = configurarEnv({ GOOGLE_OAUTH_CLIENT_ID: "client", GOOGLE_OAUTH_CLIENT_SECRET: "client-secret", GOOGLE_OAUTH_REFRESH_TOKEN: "refresh", MAIL_FROM: "Martins <loja@example.test>" });
    let chamada;
    try {
        const service = new EmailService({ fetchImpl: async (...args) => { chamada = args; return resposta(200, { access_token: "access" }); } });
        assert.equal(await service.verificarConexao(), true);
        assert.equal(chamada[0], "https://oauth2.googleapis.com/token");
        assert.equal(chamada[1].method, "POST");
    } finally { restaurar(); }
});

test("envia mensagem de recuperação pelo endpoint Gmail com o escopo de envio", async () => {
    const restaurar = configurarEnv({ GOOGLE_OAUTH_CLIENT_ID: "client", GOOGLE_OAUTH_CLIENT_SECRET: "client-secret", GOOGLE_OAUTH_REFRESH_TOKEN: "refresh", MAIL_FROM: "Martins <loja@example.test>" });
    const chamadas = [];
    try {
        const service = new EmailService({ fetchImpl: async (...args) => {
            chamadas.push(args);
            return chamadas.length === 1 ? resposta(200, { access_token: "access" }) : resposta(200, { id: "message-id" });
        } });
        await service.enviarLinkRedefinicao("usuario@example.test", "https://app.example.test/redefinir?token=abc");
        assert.equal(chamadas[1][0], "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
        assert.equal(chamadas[1][1].headers.authorization, "Bearer access");
        const mime = Buffer.from(JSON.parse(chamadas[1][1].body).raw, "base64url").toString("utf8");
        assert.match(mime, /To: usuario@example\.test/);
        const corpos = [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)(?=\r\n--controle-vendas-email)/g)]
            .map(([, conteudo]) => Buffer.from(conteudo.replace(/\r\n/g, ""), "base64").toString("utf8"));
        assert.ok(corpos.some((corpo) => corpo.includes("token=abc")));
        assert.ok(corpos.some((corpo) => corpo.includes("Redefina sua senha")));
    } finally { restaurar(); }
});

test("não inicia chamadas remotas sem a configuração OAuth", async () => {
    const restaurar = configurarEnv();
    try {
        const service = new EmailService({ fetchImpl: async () => { throw new Error("não deveria chamar a rede"); } });
        await assert.rejects(service.verificarConexao(), { code: "GOOGLE_OAUTH_NOT_CONFIGURED" });
        await assert.rejects(service.enviarLinkRedefinicao("usuario@example.test", "https://example.test"), { code: "GOOGLE_OAUTH_NOT_CONFIGURED" });
    } finally { restaurar(); }
});

test("rejeita falha de renovação sem revelar token nem corpo recebido", async () => {
    const restaurar = configurarEnv({ GOOGLE_OAUTH_CLIENT_ID: "client", GOOGLE_OAUTH_CLIENT_SECRET: "client-secret", GOOGLE_OAUTH_REFRESH_TOKEN: "refresh", MAIL_FROM: "loja@example.test" });
    try {
        const service = new EmailService({ fetchImpl: async () => resposta(400, { error: "invalid_grant", refresh_token: "sensitive" }) });
        await assert.rejects(service.verificarConexao(), { code: "GOOGLE_OAUTH_REAUTH_REQUIRED" });
    } finally { restaurar(); }
});

test("bloqueia destinatário com quebra de linha", () => {
    const restaurar = configurarEnv({ GOOGLE_OAUTH_CLIENT_ID: "client", GOOGLE_OAUTH_CLIENT_SECRET: "client-secret", GOOGLE_OAUTH_REFRESH_TOKEN: "refresh", MAIL_FROM: "loja@example.test" });
    try {
        const service = new EmailService();
        assert.throws(() => service.criarMensagem("alvo@example.test\r\nBcc: outro@example.test", "https://example.test"), TypeError);
    } finally { restaurar(); }
});

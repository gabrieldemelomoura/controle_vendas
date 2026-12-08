const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ejs = require("ejs");
const bcrypt = require("bcryptjs");
const LoginProtectionService = require("../mvc/services/LoginProtectionService");
const LoginController = require("../mvc/controllers/LoginController");

function browserRequest(overrides = {}) {
    return {
        ip: "203.0.113.8",
        headers: { "user-agent": "Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36", "sec-fetch-site": "same-origin" },
        socket: { remoteAddress: "203.0.113.8" },
        ...overrides,
    };
}

test("login reconhece somente cookie de aparelho assinado pelo servidor", () => {
    const protecao = new LoginProtectionService({ secret: "segredo-teste" });
    let cookieEmitido;
    protecao.gravarDispositivoConfiavel({ cookie: (nome, valor, opcoes) => { cookieEmitido = { nome, valor, opcoes }; } });
    assert.equal(cookieEmitido.nome, "login_device");
    assert.equal(cookieEmitido.opcoes.httpOnly, true);
    const requestConhecida = browserRequest({ headers: { cookie: `${cookieEmitido.nome}=${encodeURIComponent(cookieEmitido.valor)}` } });
    assert.equal(protecao.dispositivoConhecido(requestConhecida), true);
    requestConhecida.headers.cookie = "login_device=v1.falso.assinatura-invalida";
    assert.equal(protecao.dispositivoConhecido(requestConhecida), false);
});

test("risco adaptativo escala falhas e honeypot sem bloquear um primeiro login normal", () => {
    let agora = 1_000_000;
    const protecao = new LoginProtectionService({ secret: "segredo-teste", agora: () => agora });
    const req = browserRequest();
    const primeira = protecao.avaliar({ req, identifier: "gabriel@example.test" });
    assert.equal(primeira.risco, "baixo");
    for (let i = 0; i < 3; i += 1) protecao.registrarFalha(primeira.chaveConta);
    const depoisDasFalhas = protecao.avaliar({ req: browserRequest({ ip: "203.0.113.9" }), identifier: "GABRIEL@example.test" });
    assert.equal(depoisDasFalhas.falhasRecentes, 3);
    assert.equal(depoisDasFalhas.risco, "medio");
    const honeypot = protecao.avaliar({ req: browserRequest({ ip: "203.0.113.10" }), identifier: "outro@example.test", honeypot: "bot" });
    assert.equal(honeypot.risco, "alto");
    agora += 16 * 60 * 1000;
    const aposExpiracao = protecao.avaliar({ req: browserRequest({ ip: "203.0.113.11" }), identifier: "gabriel@example.test" });
    assert.equal(aposExpiracao.falhasRecentes, 0);
});

test("controle de capacidade limita logins simultâneos e libera vaga", () => {
    const protecao = new LoginProtectionService({ maxLoginsSimultaneos: 2 });
    assert.equal(protecao.adquirirCapacidade(), true);
    assert.equal(protecao.adquirirCapacidade(), true);
    assert.equal(protecao.adquirirCapacidade(), false);
    protecao.liberarCapacidade();
    assert.equal(protecao.adquirirCapacidade(), true);
});

test("risco alto encerra a tentativa antes de consultar o usuário", async () => {
    let consultouBanco = false;
    let status;
    const protecao = {
        avaliar: () => ({ risco: "alto", chaveConta: "hash" }),
        adquirirCapacidade: () => { assert.fail("não deveria reservar capacidade"); },
    };
    const controller = new LoginController({ get() {}, post() {} }, {
        buscarPorUsuario: async () => { consultouBanco = true; },
    }, {}, protecao, {});
    const res = {
        locals: { csrfToken: "csrf" },
        set: () => {},
        status: (codigo) => { status = codigo; return res; },
        render: (view, locals) => ({ view, locals }),
    };
    const resposta = await controller.autenticar({ body: { usuario: "gabriel@example.test", senha: "SenhaValida123" }, ip: "203.0.113.3", headers: {} }, res);
    assert.equal(status, 429);
    assert.equal(resposta.view, "Login/login");
    assert.equal(consultouBanco, false);
});

test("risco médio sem token solicita CAPTCHA antes de consultar o banco", async () => {
    let consultouBanco = false;
    let status;
    const protecao = {
        avaliar: () => ({ risco: "medio", chaveConta: "hash" }),
        adquirirCapacidade: () => { assert.fail("CAPTCHA ausente não deve reservar capacidade"); },
    };
    const captcha = { disponivel: true, siteKey: "site-key", verificar: async () => false };
    const controller = new LoginController({ get() {}, post() {} }, {
        buscarPorUsuario: async () => { consultouBanco = true; },
    }, {}, protecao, captcha);
    const res = {
        locals: { csrfToken: "csrf" },
        status: (codigo) => { status = codigo; return res; },
        render: (view, locals) => ({ view, locals }),
    };
    const resposta = await controller.autenticar({ body: { usuario: "gabriel@example.test", senha: "SenhaValida123" }, ip: "203.0.113.3", headers: {} }, res);
    assert.equal(status, 428);
    assert.equal(resposta.locals.captchaRequired, true);
    assert.equal(resposta.locals.captchaSiteKey, "site-key");
    assert.equal(consultouBanco, false);
});

test("após três senhas incorretas, a quarta tentativa pede CAPTCHA antes do banco", async () => {
    const model = { buscarPorUsuario: async () => null };
    const captcha = { disponivel: true, siteKey: "site-key-fixture", verificar: async () => false };
    const controller = new LoginController({ get() {}, post() {} }, model, {}, new LoginProtectionService({ secret: "teste-limiar" }), captcha);
    const req = {
        ip: "203.0.113.44",
        headers: { "user-agent": "Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36", "sec-fetch-site": "same-origin" },
        body: { usuario: "lalala@example.test", senha: "SenhaIncorreta123" },
    };
    let resposta;
    for (let tentativa = 1; tentativa <= 4; tentativa += 1) {
        let status = 200;
        const res = {
            locals: { csrfToken: "csrf" },
            status: (codigo) => { status = codigo; return res; },
            render: (view, locals) => { resposta = { status, view, locals }; return resposta; },
        };
        await controller.autenticar(req, res);
        if (tentativa < 4) assert.equal(resposta.status, 401);
    }
    assert.equal(resposta.status, 428);
    assert.equal(resposta.locals.captchaRequired, true);
    assert.equal(resposta.locals.captchaSiteKey, "site-key-fixture");
});

test("tentativa válida grava o aparelho, inicia sessão e libera capacidade", async () => {
    let liberou = false;
    let dispositivoGravado = false;
    let destino;
    const hash = await bcrypt.hash("SenhaValida123", 4);
    const protecao = {
        avaliar: () => ({ risco: "baixo", chaveConta: "hash-conta" }),
        adquirirCapacidade: () => true,
        registrarSucesso: (_chave, res) => { dispositivoGravado = true; res.cookie("login_device", "assinatura"); },
        liberarCapacidade: () => { liberou = true; },
        registrarFalha: () => assert.fail("credencial válida não deve contar como falha"),
    };
    const controller = new LoginController({ get() {}, post() {} }, {
        buscarPorUsuario: async () => ({ id: 2, nome: "Gabriel", perfil: "admin", ativo: 1, status_aprovacao: "aprovado", versao_sessao: 0, senha_hash: hash }),
    }, {}, protecao, { disponivel: false, siteKey: "" });
    const req = { body: { usuario: "gabriel@example.test", senha: "SenhaValida123" }, ip: "203.0.113.2", headers: {}, session: {
        regenerate: (callback) => callback(null),
        save: (callback) => callback(null),
    } };
    const res = {
        locals: {}, cookie: () => {},
        redirect: (url) => { destino = url; },
    };
    await controller.autenticar(req, res);
    assert.equal(dispositivoGravado, true);
    assert.equal(req.session.usuario.id, 2);
    assert.equal(destino, "/home");
    assert.equal(liberou, true);
});

test("tela de login mostra o honeypot e só carrega CAPTCHA quando o risco pede", async () => {
    const view = path.join(__dirname, "..", "mvc", "views", "Login", "login.ejs");
    const html = await ejs.renderFile(view, {
        erro: "Confirme a verificação adicional.", aba: "login", csrfToken: "csrf-fixture",
        captchaRequired: true, captchaSiteKey: "site-key-fixture", usuarioDigitado: "gabriel@example.test",
    });
    assert.match(html, /name="website"/);
    assert.match(html, /cf-turnstile/);
    assert.match(html, /data-action="login"/);
    assert.match(html, /site-key-fixture/);
    assert.match(html, /api\.js/);
    assert.match(html, /gabriel@example\.test/);
});

test("tela de cadastro não quebra quando a resposta não define captchaRequired", async () => {
    const view = path.join(__dirname, "..", "mvc", "views", "Login", "login.ejs");
    const html = await ejs.renderFile(view, {
        erro: "Não foi possível criar a conta. Tente novamente.", aba: "cadastro", csrfToken: "csrf-fixture",
        captchaCadastro: false, captchaSiteKey: "", usuarioDigitado: "",
    });
    assert.match(html, /Não foi possível criar a conta/);
    assert.match(html, /signup-panel/);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const { criarMiddlewaresAutenticacao } = require("../mvc/middlewares/Autenticacao");
const LoginController = require("../mvc/controllers/LoginController");
const UsuarioController = require("../mvc/controllers/UsuarioController");
const UsuarioModel = require("../mvc/model/UsuarioModel");

test("novo cadastro fica pendente e avisa todos os destinatários configurados no servidor", async () => {
    const envOriginal = {
        nodeEnv: process.env.NODE_ENV,
        adminEmail: process.env.ADMIN_NOTIFICATION_EMAIL,
        baseUrl: process.env.APP_BASE_URL,
    };
    process.env.NODE_ENV = "test";
    process.env.ADMIN_NOTIFICATION_EMAIL = "admin@empresa.test, proprietario@empresa.test;admin@empresa.test";
    process.env.APP_BASE_URL = "https://sistema.empresa.test";
    let criado;
    let sessaoIniciada = false;
    const avisos = [];
    const controller = new LoginController(
        { get() {}, post() {} },
        { criarUsuario: async (...dados) => { criado = dados; return 44; } },
        { enviarAvisoCadastro: async (...dados) => avisos.push(dados) },
        undefined,
        { disponivel: false, siteKey: "", verificar: async () => false },
    );
    controller.iniciarSessao = async () => { sessaoIniciada = true; };
    const res = {
        status(codigo) { this.codigo = codigo; return this; },
        render(view, locals) { this.view = view; this.locals = locals; return this; },
    };
    try {
        await controller.cadastrar({
            body: { nome: "Solicitante", usuario: "pessoa@empresa.test", senha: "SenhaSegura123!" },
            ip: "203.0.113.5",
        }, res);
        assert.equal(res.codigo, 202);
        assert.match(res.locals.mensagem, /Um administrador analisará/);
        assert.equal(criado[0], "Solicitante");
        assert.equal(criado[1], "pessoa@empresa.test");
        assert.equal(sessaoIniciada, false);
        assert.equal(avisos.length, 2);
        assert.equal(avisos[0][0], "admin@empresa.test");
        assert.equal(avisos[1][0], "proprietario@empresa.test");
        assert.equal(new URL(avisos[0][3]).origin, "https://sistema.empresa.test");
    } finally {
        for (const [key, value] of [["NODE_ENV", envOriginal.nodeEnv], ["ADMIN_NOTIFICATION_EMAIL", envOriginal.adminEmail], ["APP_BASE_URL", envOriginal.baseUrl]]) {
            if (value === undefined) delete process.env[key]; else process.env[key] = value;
        }
    }
});

test("conta pendente não autentica e não passa pelo middleware de sessão", async () => {
    const conexao = { execute: async () => [[{ id: 8, nome: "Pendente", perfil: "usuario", ativo: 1, status_aprovacao: "pendente", versao_sessao: 0 }]] };
    const { exigirLogin } = criarMiddlewaresAutenticacao(conexao);
    let destino;
    const req = { session: { usuario: { id: 8, versaoSenha: 0 }, destroy: (cb) => cb() } };
    const res = { clearCookie() {}, redirect: (url) => { destino = url; } };
    await exigirLogin(req, res, () => assert.fail("conta pendente passou pela autenticação"));
    assert.equal(destino, "/login");
});

test("decisão administrativa só aceita os valores aprovados/rejeitados e redireciona para a fila", async () => {
    const decisoes = [];
    const controller = new UsuarioController({ get() {}, post() {} }, { decidirSolicitacao: async (...args) => { decisoes.push(args); return true; } });
    let destino;
    const res = { redirect: (url) => { destino = url; return res; } };
    await controller.decidirSolicitacao({ params: { id: "22" } }, res, "aprovado");
    assert.deepEqual(decisoes, [[22, "aprovado"]]);
    assert.equal(destino, "/admin/usuarios?status=aprovado");
});

test("promoção para administrador atualiza o perfil e invalida sessões anteriores", async () => {
    const executados = [];
    const conexao = {
        async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
        async execute(sql, parametros) {
            executados.push({ sql, parametros });
            if (sql.includes("SELECT id, perfil, ativo, status_aprovacao")) {
                return [[{ id: 12, perfil: "usuario", ativo: 1, status_aprovacao: "aprovado" }]];
            }
            if (sql.includes("UPDATE usuarios SET perfil")) return [{ affectedRows: 1 }];
            assert.fail(`consulta inesperada: ${sql}`);
        },
    };
    const model = new UsuarioModel({ getConnection: async () => conexao });
    const resultado = await model.alterarPerfil(12, "admin", 2);
    assert.deepEqual(resultado, { alterado: true, motivo: null });
    const update = executados.find((item) => item.sql.includes("UPDATE usuarios SET perfil"));
    assert.deepEqual(update.parametros, ["admin", 12]);
    assert.match(update.sql, /versao_sessao = versao_sessao \+ 1/);
});

test("não permite rebaixar o último administrador ativo", async () => {
    let fezUpdate = false;
    let rollback = false;
    const conexao = {
        async beginTransaction() {}, async commit() {}, async rollback() { rollback = true; }, release() {},
        async execute(sql) {
            if (sql.includes("SELECT id, perfil, ativo, status_aprovacao")) {
                return [[{ id: 12, perfil: "admin", ativo: 1, status_aprovacao: "aprovado" }]];
            }
            if (sql.includes("SELECT id FROM usuarios WHERE perfil = 'admin'")) return [[{ id: 12 }]];
            if (sql.includes("UPDATE usuarios SET perfil")) fezUpdate = true;
            assert.fail(`não deveria continuar após encontrar o último admin: ${sql}`);
        },
    };
    const model = new UsuarioModel({ getConnection: async () => conexao });
    const resultado = await model.alterarPerfil(12, "usuario", 24);
    assert.deepEqual(resultado, { alterado: false, motivo: "ultimo_admin" });
    assert.equal(rollback, true);
    assert.equal(fezUpdate, false);
});

test("administrador não pode alterar o próprio perfil", async () => {
    let abriuConexao = false;
    const model = new UsuarioModel({ getConnection: async () => { abriuConexao = true; } });
    const resultado = await model.alterarPerfil(7, "usuario", 7);
    assert.deepEqual(resultado, { alterado: false, motivo: "propria_conta" });
    assert.equal(abriuConexao, false);
});

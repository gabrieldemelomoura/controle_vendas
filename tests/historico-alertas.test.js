const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ejs = require("ejs");
const AnaliseVendasModel = require("../mvc/model/AnaliseVendasModel");
const AnaliseVendasController = require("../mvc/controllers/AnaliseVendasController");
const { obterDemonstracao } = require("../mvc/services/AnaliseVendasDemonstracao");
const fixture = require("./fixtures/analise-vendas");

const periodos = {
    dias: 7,
    inicioAtual: "2026-11-28",
    fimAtual: "2026-12-05",
    inicioAnterior: "2026-11-21",
    fimAnterior: "2026-11-28",
};

test("registro persiste alertas com chave idempotente e não salva produtos sem id", async () => {
    const chamadas = [];
    const linhas = fixture.map((linha) => ({ ...linha }));
    linhas.push({ nome: "Sem ID", sku: "SEM-ID", unidades_anteriores: 10, unidades_atuais: 1 });
    const model = new AnaliseVendasModel({ execute: async (sql, params) => {
        chamadas.push({ sql, params });
        return chamadas.length === 1 ? [linhas] : [{ affectedRows: 1 }];
    } }, () => new Date(2026, 11, 5, 12));
    const resultado = await model.registrarAlertas({
        dias: 7, marketplace: "mercadolivre",
        configuracao: { quedaPercentual: 30, minimoUnidades: 3 }, usuarioId: 11,
    });
    assert.equal(resultado.registrados, 1);
    assert.equal(chamadas.length, 2);
    assert.match(chamadas[1].sql, /INSERT INTO alertas_vendas/);
    assert.match(chamadas[1].sql, /ON DUPLICATE KEY UPDATE/);
    assert.equal(chamadas[1].params[0], 1);
    assert.equal(chamadas[1].params[3], "mercadolivre");
    assert.equal(chamadas[1].params[4], 7);
    assert.equal(chamadas[1].params[12], 30);
    assert.equal(chamadas[1].params[14], 11);
});

test("histórico limita leitura e status resolvido não pode ser reaberto por update", async () => {
    const chamadas = [];
    const row = { id: 42, status: "novo" };
    const model = new AnaliseVendasModel({ execute: async (sql, params) => {
        chamadas.push({ sql, params });
        return [[row]];
    } });
    assert.deepEqual(await model.obterHistorico({ limite: 500 }), [row]);
    assert.match(chamadas[0].sql, /ORDER BY CASE status/);
    assert.equal(chamadas[0].params[0], 100);
    await model.atualizarStatusAlerta({ id: 42, status: "resolvido", usuarioId: 9 });
    assert.match(chamadas[1].sql, /status <> 'resolvido'/);
    assert.deepEqual(chamadas[1].params, ["resolvido", 9, 42]);
});

test("rota registra alertas sob login e CSRF e normaliza os filtros submetidos", async () => {
    const rotas = [];
    let parametros;
    let destino;
    const controller = new AnaliseVendasController(
        { get: (...args) => rotas.push(args), post: (...args) => rotas.push(args) },
        { registrarAlertas: async (opcoes) => { parametros = opcoes; return { registrados: 1 }; }, obterHistorico: async () => [] },
        obterDemonstracao,
        { obter: async () => ({ quedaPercentual: 30, minimoUnidades: 3 }) }
    );
    const rotaRegistro = rotas.find((rota) => rota[0] === "/relatorios/alertas/registrar");
    const rotaStatus = rotas.find((rota) => rota[0] === "/relatorios/alertas/:id/status");
    assert.ok(rotaRegistro);
    assert.ok(rotaRegistro.slice(1).every((handler) => typeof handler === "function"));
    assert.ok(rotaStatus);
    assert.ok(rotaStatus.slice(1).every((handler) => typeof handler === "function"));
    await controller.registrarAlertas({ body: { dias: "999", marketplace: "site-falso" }, session: { usuario: { id: 8 } } }, {
        redirect: (url) => { destino = url; },
    });
    assert.deepEqual(parametros, { dias: 7, marketplace: "", configuracao: { quedaPercentual: 30, minimoUnidades: 3 }, usuarioId: 8 });
    assert.match(destino, /historico=registrado&quantidade=1/);
});

test("status rejeita valores e IDs inválidos sem atualizar o modelo", async () => {
    let alteracoes = 0;
    let codigo;
    const controller = new AnaliseVendasController(
        { get() {}, post() {} },
        { atualizarStatusAlerta: async () => { alteracoes += 1; } },
        obterDemonstracao,
        { obter: async () => ({ quedaPercentual: 30, minimoUnidades: 3 }) }
    );
    await controller.atualizarStatusAlerta({ params: { id: "x" }, body: { status: "admin" }, session: { usuario: { id: 8 } } }, {
        status: (value) => { codigo = value; return { redirect() {} }; },
    });
    assert.equal(codigo, 400);
    assert.equal(alteracoes, 0);
});

test("demonstração não renderiza a ação de persistir fixtures no histórico", async () => {
    const dados = obterDemonstracao({ dias: 7, agora: new Date(2026, 11, 5, 12) });
    const html = await ejs.renderFile(path.join(__dirname, "..", "mvc", "views", "Relatorios", "analise-vendas.ejs"), {
        ...dados, dias: 7, marketplace: "", usuario: { id: 1, nome: "Admin", perfil: "admin" },
        activePage: "relatorios", csrfToken: "csrf-demo", erro: null,
        demonstracao: true, modoDesenvolvimento: true, erroHistorico: false, alertasHistorico: [],
    });
    assert.match(html, /DEMONSTRAÇÃO — DADOS FICTÍCIOS/);
    assert.match(html, /Histórico de alertas/);
    assert.doesNotMatch(html, /action="\/relatorios\/alertas\/registrar"/);
});

test("tela exibe status e ações de leitura/resolução do histórico", async () => {
    const dados = obterDemonstracao({ dias: 7, agora: new Date(2026, 11, 5, 12) });
    const html = await ejs.renderFile(path.join(__dirname, "..", "mvc", "views", "Relatorios", "analise-vendas.ejs"), {
        ...dados, dias: 7, marketplace: "", usuario: { id: 1, nome: "Admin", perfil: "admin" },
        activePage: "relatorios", csrfToken: "csrf-test", erro: null,
        demonstracao: false, modoDesenvolvimento: false, erroHistorico: false,
        alertasHistorico: [{
            id: 12, nome_snapshot: "Luminária LED", sku_snapshot: "SKU-001", marketplace: "mercadolivre", dias: 7,
            inicio_periodo_atual: new Date(2026, 10, 28), fim_periodo_atual: new Date(2026, 11, 5),
            inicio_periodo_anterior: new Date(2026, 10, 21), fim_periodo_anterior: new Date(2026, 10, 28),
            unidades_anteriores: 10, unidades_atuais: 4, variacao_percentual: -60,
            queda_percentual: 30, minimo_unidades: 3, status: "novo", identificado_em: "2026-12-05T12:00:00Z",
        }],
    });
    assert.match(html, /Histórico de alertas/);
    assert.match(html, /Marcar como lido/);
    assert.match(html, /Resolver alerta/);
    assert.match(html, /name="_csrf" value="csrf-test"/);
});

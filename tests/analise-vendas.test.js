const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ejs = require("ejs");
const AnaliseVendasModel = require("../mvc/model/AnaliseVendasModel");
const AnaliseVendasController = require("../mvc/controllers/AnaliseVendasController");
const fixture = require("./fixtures/analise-vendas");
const { obterDemonstracao } = require("../mvc/services/AnaliseVendasDemonstracao");

test("comparação só alerta queda relevante com base mínima e classifica cenários de teste", () => {
    const produtos = AnaliseVendasModel.analisarProdutos(fixture);
    const porSku = new Map(produtos.map((produto) => [produto.sku, produto]));
    assert.deepEqual(produtos.filter((produto) => produto.alerta_queda).map((produto) => produto.sku), ["SKU-QUEDA"]);
    assert.equal(porSku.get("SKU-QUEDA").variacao_percentual, -60);
    assert.equal(porSku.get("SKU-LEVE").situacao, "queda_leve");
    assert.equal(porSku.get("SKU-BASE").situacao, "base_insuficiente");
    assert.equal(porSku.get("SKU-BASE").alerta_queda, false);
    assert.equal(porSku.get("SKU-NOVO").situacao, "novo");
    assert.equal(porSku.get("SKU-NOVO").variacao_percentual, null);
    assert.equal(porSku.get("SKU-SEM-VENDA").situacao, "sem_dados");
});

test("períodos usam janelas completas e consecutivas, sem incluir o dia atual", () => {
    const agora = new Date(2026, 11, 5, 16, 30);
    assert.deepEqual(AnaliseVendasModel.obterPeriodos(7, agora), {
        dias: 7,
        inicioAtual: "2026-11-28",
        fimAtual: "2026-12-05",
        inicioAnterior: "2026-11-21",
        fimAnterior: "2026-11-28",
    });
    assert.equal(AnaliseVendasModel.obterPeriodos(365, agora).dias, 7);
    assert.equal(AnaliseVendasModel.obterPeriodos(30, agora).inicioAtual, "2026-11-05");
});

test("AnaliseVendasModel consulta só vendas aprovadas com parâmetros e filtro de marketplace", async () => {
    let chamada;
    const model = new AnaliseVendasModel({ execute: async (sql, params) => {
        chamada = { sql, params };
        return [fixture];
    } }, () => new Date(2026, 11, 5, 12));
    const resultado = await model.obterComparativo({ dias: 7, marketplace: "mercadolivre" });

    assert.match(chamada.sql, /FROM produtos p\s+LEFT JOIN/);
    assert.match(chamada.sql, /status_normalizado IN/);
    assert.match(chamada.sql, /mc\.marketplace = \?/);
    assert.doesNotMatch(chamada.sql, /INSERT|UPDATE|DELETE/i);
    assert.equal(chamada.params.length, 11);
    assert.equal(chamada.params[10], "mercadolivre");
    assert.equal(resultado.alertas.length, 1);
    assert.equal(resultado.totais.unidadesAtuais, 12);
    assert.equal(resultado.totais.unidadesAnteriores, 16);
});

test("rota de análise exige autenticação e normaliza período e canal", async () => {
    const rotas = [];
    let filtros;
    let render;
    const model = { obterComparativo: async (opcoes) => {
        filtros = opcoes;
        return { periodos: null, produtos: [], alertas: [], totais: { unidadesAtuais: 0, unidadesAnteriores: 0, produtosAnalisados: 0 } };
    } };
    const controller = new AnaliseVendasController(
        { get: (...args) => rotas.push(args), post: (...args) => rotas.push(args) },
        model, undefined, { obter: async () => ({ quedaPercentual: 30, minimoUnidades: 3 }) }
    );
    const rota = rotas[0];
    assert.equal(rota[0], "/relatorios");
    assert.equal(typeof rota[1], "function");
    assert.equal(typeof rota[2], "function");
    await controller.listar({ query: { dias: "365", marketplace: "nada" }, session: { usuario: { id: 9 } } }, {
        locals: { csrfToken: "csrf-test" },
        render: (view, locals) => { render = { view, locals }; },
    });
    assert.deepEqual(filtros, { dias: 7, marketplace: "", configuracao: { quedaPercentual: 30, minimoUnidades: 3 } });
    assert.equal(render.view, "Relatorios/analise-vendas");
    assert.equal(render.locals.csrfToken, "csrf-test");
});

test("demonstração usa fixtures no ambiente development sem consultar o model", async () => {
    const anterior = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    try {
        let chamadasBanco = 0;
        let render;
        const controller = new AnaliseVendasController(
            { get() {}, post() {} },
            { obterComparativo: async () => { chamadasBanco += 1; throw new Error("não deveria consultar o banco"); } },
            obterDemonstracao,
            { obter: async () => ({ quedaPercentual: 30, minimoUnidades: 3 }) }
        );
        await controller.listar({ query: { demo: "1", dias: "7" }, session: { usuario: { id: 1 } } }, {
            locals: {},
            render: (view, locals) => { render = { view, locals }; },
        });
        assert.equal(chamadasBanco, 0);
        assert.equal(render.locals.demonstracao, true);
        assert.equal(render.locals.alertas.length, 1);
        assert.equal(render.locals.produtos.find((produto) => produto.sku === "SKU-QUEDA").variacao_percentual, -60);
    } finally {
        if (anterior === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = anterior;
    }
});

test("parâmetro demo é ignorado fora de development", async () => {
    const anterior = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
        let chamadasBanco = 0;
        let render;
        const controller = new AnaliseVendasController(
            { get() {}, post() {} },
            { obterComparativo: async () => {
                chamadasBanco += 1;
                return { periodos: null, produtos: [], alertas: [], totais: { unidadesAtuais: 0, unidadesAnteriores: 0, produtosAnalisados: 0 } };
            } },
            () => { throw new Error("demonstração não pode rodar em produção"); },
            { obter: async () => ({ quedaPercentual: 30, minimoUnidades: 3 }) }
        );
        await controller.listar({ query: { demo: "1" }, session: { usuario: { id: 1 } } }, {
            locals: {},
            render: (view, locals) => { render = locals; },
        });
        assert.equal(chamadasBanco, 1);
        assert.equal(render.demonstracao, false);
        assert.equal(render.modoDesenvolvimento, false);
    } finally {
        if (anterior === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = anterior;
    }
});

test("tela renderiza gráfico, comparativo e alerta usando dados fictícios", async () => {
    const model = new AnaliseVendasModel({ execute: async () => [fixture] }, () => new Date(2026, 11, 5, 12));
    const dados = await model.obterComparativo({ dias: 7 });
    const html = await ejs.renderFile(path.join(__dirname, "..", "mvc", "views", "Relatorios", "analise-vendas.ejs"), {
        ...dados,
        dias: 7,
        marketplace: "",
        usuario: { id: 1, nome: "Admin", perfil: "admin" },
        activePage: "relatorios",
        csrfToken: "csrf-fixture",
        erro: null,
    });
    assert.match(html, /Análise de vendas/);
    assert.match(html, /Comparação por produto/);
    assert.match(html, /Luminária LED de mesa/);
    assert.match(html, /-60%/);
    assert.match(html, /analysis-bar-current/);
    assert.match(html, /name="dias"/);
    assert.match(html, /name="marketplace"/);
});

test("tela exibe estado vazio sem vendas, sem inventar resultados", async () => {
    const html = await ejs.renderFile(path.join(__dirname, "..", "mvc", "views", "Relatorios", "analise-vendas.ejs"), {
        periodos: { inicioAtual: "2026-11-28", fimAtual: "2026-12-05", inicioAnterior: "2026-11-21", fimAnterior: "2026-11-28" },
        produtos: [], alertas: [], totais: { unidadesAtuais: 0, unidadesAnteriores: 0, produtosAnalisados: 0 },
        dias: 7, marketplace: "", usuario: { id: 1, nome: "Admin", perfil: "admin" },
        activePage: "relatorios", csrfToken: "csrf-fixture", erro: null,
    });
    assert.match(html, /A comparação aparecerá após a importação das vendas/);
    assert.match(html, /Nenhuma queda relevante detectada/);
    assert.match(html, /0 alerta\(s\)/);
});

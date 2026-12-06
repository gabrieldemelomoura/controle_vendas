const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ejs = require("ejs");
const ConfiguracaoAlertaModel = require("../mvc/model/ConfiguracaoAlertaModel");
const ConfiguracaoAlertaController = require("../mvc/controllers/ConfiguracaoAlertaController");
const AnaliseVendasModel = require("../mvc/model/AnaliseVendasModel");
const fixture = require("./fixtures/analise-vendas");

test("configuração de alerta lê os valores persistidos e preserva os padrões", async () => {
    const padrao = new ConfiguracaoAlertaModel({ execute: async () => [[]] });
    const customizada = new ConfiguracaoAlertaModel({ execute: async () => [[{ queda_percentual: 45, minimo_unidades: 8 }]] });
    assert.deepEqual(await padrao.obter(), { quedaPercentual: 30, minimoUnidades: 3 });
    assert.deepEqual(await customizada.obter(), { quedaPercentual: 45, minimoUnidades: 8 });
});

test("configuração mantém os padrões quando a tabela da migration ainda não existe", async () => {
    const model = new ConfiguracaoAlertaModel({ execute: async () => { const erro = new Error("tabela inexistente"); erro.code = "ER_NO_SUCH_TABLE"; throw erro; } });
    assert.deepEqual(await model.obter(), { quedaPercentual: 30, minimoUnidades: 3 });
});

test("configuração salva apenas os campos validados e o administrador responsável", async () => {
    let chamada;
    const model = new ConfiguracaoAlertaModel({ execute: async (sql, parametros) => { chamada = { sql, parametros }; return [{ affectedRows: 1 }]; } });
    await model.salvar({ quedaPercentual: 45, minimoUnidades: 8, atualizadoPor: 7 });
    assert.match(chamada.sql, /^UPDATE configuracoes_alerta_vendas/);
    assert.deepEqual(chamada.parametros, [45, 8, 7]);
});

test("rota de configuração exige login, admin e CSRF", () => {
    const rotas = [];
    new ConfiguracaoAlertaController({ get: (...args) => rotas.push(args), post: (...args) => rotas.push(args) }, {});
    assert.equal(rotas[0][0], "/admin/configuracoes/alertas");
    assert.equal(rotas[1][0], "/admin/configuracoes/alertas");
    assert.equal(rotas[1].length, 5);
    assert.ok(rotas[1].slice(1).every((handler) => typeof handler === "function"));
});

test("controller valida limites antes de persistir e salva configuração válida", async () => {
    let gravacoes = 0;
    let redirect;
    let render;
    const controller = new ConfiguracaoAlertaController({ get() {}, post() {} }, {
        obter: async () => ({ quedaPercentual: 30, minimoUnidades: 3 }),
        salvar: async () => { gravacoes += 1; },
    });
    const resposta = {
        locals: { csrfToken: "csrf" },
        status(codigo) { this.codigo = codigo; return this; },
        render(view, locais) { render = { view, locais, status: this.codigo || 200 }; return this; },
        redirect(url) { redirect = url; return this; },
    };

    await controller.salvar({ body: { quedaPercentual: "2", minimoUnidades: "3" }, session: { usuario: { id: 9 } } }, resposta);
    assert.equal(gravacoes, 0);
    assert.equal(render.status, 400);
    assert.match(render.locais.erro, /entre 5 e 90/);

    await controller.salvar({ body: { quedaPercentual: "45", minimoUnidades: "8" }, session: { usuario: { id: 9 } } }, resposta);
    assert.equal(gravacoes, 1);
    assert.equal(redirect, "/admin/configuracoes/alertas?salvo=1");
});

test("limites configurados são aplicados às classificações dos produtos", async () => {
    const model = new AnaliseVendasModel({ execute: async () => [fixture] }, () => new Date(2026, 11, 5, 12));
    const resultado = await model.obterComparativo({ dias: 7, configuracao: { quedaPercentual: 50, minimoUnidades: 5 } });
    assert.deepEqual(resultado.alertas.map((produto) => produto.sku), ["SKU-QUEDA"]);
    assert.equal(resultado.produtos.find((produto) => produto.sku === "SKU-LEVE").situacao, "base_insuficiente");
    assert.deepEqual(resultado.configuracao, { quedaPercentual: 50, minimoUnidades: 5 });
});

test("página de configuração mostra os controles, os limites e o token CSRF", async () => {
    const html = await ejs.renderFile(path.join(__dirname, "..", "mvc", "views", "Admin", "configuracao-alertas.ejs"), {
        usuario: { id: 1, nome: "Admin", perfil: "admin" },
        activePage: "configuracoes-alertas",
        csrfToken: "csrf-fixture",
        configuracao: { quedaPercentual: 30, minimoUnidades: 3 },
        erro: null,
        sucesso: null,
    });
    assert.match(html, /name="quedaPercentual"/);
    assert.match(html, /name="minimoUnidades"/);
    assert.match(html, /value="csrf-fixture"/);
    assert.match(html, /value="30"/);
    assert.match(html, /value="3"/);
});

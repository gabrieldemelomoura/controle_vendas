const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ejs = require("ejs");
const VendaModel = require("../mvc/model/VendaModel");
const VendaController = require("../mvc/controllers/VendaController");

test("VendaModel lista vendas com filtros parametrizados e paginação", async () => {
    const chamadas = [];
    const conexao = {
        async execute(sql, parametros) {
            chamadas.push({ sql, parametros });
            if (sql.includes("COUNT(*) AS total")) return [[{ total: "21", faturamento: "250.00", liquido_marketplace: "190.00" }]];
            return [[{ id: 4, pedido_externo_id: "ML-42", status_normalizado: "aprovada", marketplace: "mercadolivre", quantidade_itens: "2", unidades: "3.000" }]];
        },
    };
    const resultado = await new VendaModel(conexao).listar({
        busca: "ML-", status: "aprovada", marketplace: "mercadolivre",
        dataInicio: "2026-11-01", dataFim: "2026-11-30", pagina: 2, limite: 20,
    });

    assert.equal(chamadas.length, 2);
    assert.match(chamadas[0].sql, /v\.pedido_externo_id LIKE \?/);
    assert.match(chamadas[0].sql, /v\.criado_no_marketplace_em < DATE_ADD\(\?, INTERVAL 1 DAY\)/);
    assert.deepEqual(chamadas[0].parametros, ["%ML-%", "aprovada", "mercadolivre", "2026-11-01 00:00:00", "2026-11-30 00:00:00", 20, 20]);
    assert.deepEqual(chamadas[1].parametros, chamadas[0].parametros.slice(0, 5));
    assert.equal(resultado.total, 21);
    assert.equal(resultado.vendas[0].unidades, 3);
    assert.equal(resultado.faturamento, 250);
});

test("VendaModel busca detalhes e não consulta venda inexistente por partes", async () => {
    const chamadas = [];
    const conexao = { async execute(sql, parametros) {
        chamadas.push({ sql, parametros });
        if (chamadas.length === 1) return [[{ id: 8, pedido_externo_id: "PED-8", marketplace: "mercadolivre" }]];
        if (chamadas.length === 2) return [[{ nome_produto_snapshot: "Item", quantidade: "2.000", total_item: "30.00" }]];
        return [[{ categoria: "frete", valor: "-5.00" }]];
    } };
    const model = new VendaModel(conexao);
    const detalhe = await model.buscarPorId("8");
    assert.equal(detalhe.venda.pedido_externo_id, "PED-8");
    assert.equal(detalhe.itens.length, 1);
    assert.equal(detalhe.lancamentos.length, 1);
    assert.deepEqual(chamadas.map((chamada) => chamada.parametros), [["8"], ["8"], ["8"]]);

    const inexistente = await new VendaModel({ execute: async () => [[], []] }).buscarPorId("404");
    assert.equal(inexistente, null);
});

test("VendaController registra listagem e detalhes atrás de autenticação", () => {
    const rotas = [];
    new VendaController({ get: (...args) => rotas.push(args) }, {});
    assert.deepEqual(rotas.map(([caminho]) => caminho), ["/venda", "/venda/:id"]);
    assert.ok(rotas.every(([, middleware, handler]) => typeof middleware === "function" && typeof handler === "function"));
});

test("VendaController normaliza filtros, limita página e exibe erro de datas", async () => {
    const rotas = [];
    const filtrosConsultados = [];
    const model = { listar: async (filtros) => {
        filtrosConsultados.push(filtros);
        return { vendas: [], total: 41, faturamento: "100", liquidoMarketplace: "75" };
    } };
    const controller = new VendaController({ get: (...args) => rotas.push(args) }, model);
    const handler = rotas.find(([caminho]) => caminho === "/venda")[2];
    let render;
    const req = { query: { pagina: "999", status: "foo", marketplace: "amazon", dataInicio: "2026-11-02", dataFim: "2026-11-03" }, session: { usuario: { id: 1 } } };
    const res = { locals: { csrfToken: "csrf" }, render: (...args) => { render = args; } };
    await handler(req, res);
    assert.equal(filtrosConsultados[0].pagina, 999);
    assert.equal(filtrosConsultados[0].status, "");
    assert.equal(filtrosConsultados[0].marketplace, "amazon");
    assert.equal(filtrosConsultados[1].pagina, 3);
    assert.equal(render[1].pagina, 3);
    assert.equal(render[1].totalPaginas, 3);
    assert.equal(render[1].activePage, "vendas");

    let chamadaModel = false;
    const controllerDatas = new VendaController({ get: (...args) => rotas.push(args) }, { listar: async () => { chamadaModel = true; } });
    const handlerDatas = rotas.filter(([caminho]) => caminho === "/venda").at(-1)[2];
    let respostaDatas;
    await controllerDatas.listar({ query: { dataInicio: "2026-02-30" }, session: { usuario: { id: 1 } } }, {
        locals: {}, status: (codigo) => ({ render: (view, locals) => { respostaDatas = { codigo, view, locals }; } }),
        render: (view, locals) => { respostaDatas = { codigo: 200, view, locals }; },
    });
    assert.equal(chamadaModel, false);
    assert.equal(respostaDatas.locals.erro, "Informe datas válidas no formato dia/mês/ano.");
});

test("telas de vendas mostram lista vazia e detalhes em modo de consulta", async () => {
    const locals = { activePage: "vendas", usuario: { id: 1, nome: "Admin", perfil: "admin" }, csrfToken: "csrf-fixture" };
    const lista = await ejs.renderFile(path.join(__dirname, "..", "mvc", "views", "venda", "venda.ejs"), {
        ...locals, filtros: { busca: "", status: "", marketplace: "", dataInicio: "", dataFim: "" },
        erro: null, vendas: [], total: 0, faturamento: 0, liquidoMarketplace: 0, pagina: 1, totalPaginas: 1,
    });
    assert.match(lista, /Nenhuma venda encontrada/);
    assert.match(lista, /name="dataInicio"/);
    assert.match(lista, /csrf-fixture/);

    const detalhe = await ejs.renderFile(path.join(__dirname, "..", "mvc", "views", "venda", "detalhe.ejs"), {
        ...locals, venda: { id: 1, pedido_externo_id: "PED-1", moeda: "BRL", marketplace: "mercadolivre", status_normalizado: "aprovada", valor_total_bruto: "100.00", valor_liquido_marketplace: null },
        itens: [], lancamentos: [], erro: null,
    });
    assert.match(detalhe, /Pedido #PED-1/);
    assert.match(detalhe, /Não informado/);
    assert.match(detalhe, /modo de consulta/);
});

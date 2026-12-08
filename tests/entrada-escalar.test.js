const test = require("node:test");
const assert = require("node:assert/strict");
const { validarEntradasEscalares } = require("../mvc/middlewares/EntradasEscalares");

function executar(req) {
    let status;
    let mensagem;
    let passou = false;
    const res = {
        status(valor) { status = valor; return this; },
        send(valor) { mensagem = valor; return this; },
    };
    validarEntradasEscalares(req, res, () => { passou = true; });
    return { status, mensagem, passou };
}

test("aceita campos de formulário recebidos como strings", () => {
    assert.deepEqual(executar({
        body: { nome: "Gabriel", quantidade: "12" },
        query: { pagina: "2" },
        params: { id: "42" },
    }), { status: undefined, mensagem: undefined, passou: true });
});

test("rejeita arrays e objetos aninhados no corpo", () => {
    for (const body of [
        { nome: ["um", "dois"] },
        { nome: { valor: "Gabriel" } },
        ["valor"],
        { quantidade: 12 },
    ]) {
        const resultado = executar({ body, query: {}, params: {} });
        assert.equal(resultado.status, 400);
        assert.equal(resultado.passou, false);
    }
});

test("rejeita arrays, objetos e valores não textuais na query", () => {
    for (const query of [
        { filtro: ["ativos", "inativos"] },
        { filtro: { estado: "ativos" } },
        { dias: 30 },
    ]) {
        const resultado = executar({ body: {}, query, params: {} });
        assert.equal(resultado.status, 400);
        assert.equal(resultado.passou, false);
    }
});

test("rejeita parâmetros de rota não textuais", () => {
    const resultado = executar({ body: {}, query: {}, params: { id: ["1"] } });
    assert.equal(resultado.status, 400);
    assert.equal(resultado.passou, false);
});

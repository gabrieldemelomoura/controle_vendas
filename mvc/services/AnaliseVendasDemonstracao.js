const AnaliseVendasModel = require("../model/AnaliseVendasModel");

// Fixtures para demonstração visual local. Nunca são gravadas no banco.
const linhasExemplo = [
    { id: 1, sku: "SKU-QUEDA", nome: "Luminária LED de mesa", ativo: 1, marketplace: "mercadolivre", unidades_anteriores: 10, unidades_atuais: 4, faturamento_anterior: 1000, faturamento_atual: 400 },
    { id: 2, sku: "SKU-LEVE", nome: "Garrafa térmica 750 ml", ativo: 1, marketplace: "shopee", unidades_anteriores: 4, unidades_atuais: 3, faturamento_anterior: 400, faturamento_atual: 300 },
    { id: 3, sku: "SKU-BASE", nome: "Organizador multiuso", ativo: 1, marketplace: "amazon", unidades_anteriores: 2, unidades_atuais: 0, faturamento_anterior: 80, faturamento_atual: 0 },
    { id: 4, sku: "SKU-NOVO", nome: "Suporte articulado", ativo: 1, marketplace: "mercadolivre", unidades_anteriores: 0, unidades_atuais: 5, faturamento_anterior: 0, faturamento_atual: 250 },
    { id: 5, sku: "SKU-SEM-VENDA", nome: "Capa protetora", ativo: 1, marketplace: null, unidades_anteriores: 0, unidades_atuais: 0, faturamento_anterior: 0, faturamento_atual: 0 },
];

function obterDemonstracao({ dias = 7, marketplace = "", agora = new Date(), configuracao = { quedaPercentual: 30, minimoUnidades: 3 } } = {}) {
    const canal = String(marketplace).toLowerCase();
    const linhas = canal
        ? linhasExemplo.filter((linha) => linha.marketplace === canal || linha.marketplace === null)
        : linhasExemplo;
    const produtos = AnaliseVendasModel.analisarProdutos(linhas, {
        limiteQueda: Number(configuracao.quedaPercentual) || 30,
        minimoUnidadesBase: Number(configuracao.minimoUnidades) || 3,
    });
    return {
        periodos: AnaliseVendasModel.obterPeriodos(dias, agora),
        marketplace: canal,
        produtos,
        alertas: produtos.filter((produto) => produto.alerta_queda),
        totais: produtos.reduce((totais, produto) => ({
            unidadesAtuais: totais.unidadesAtuais + produto.unidades_atuais,
            unidadesAnteriores: totais.unidadesAnteriores + produto.unidades_anteriores,
            produtosAnalisados: totais.produtosAnalisados + (produto.unidades_atuais || produto.unidades_anteriores ? 1 : 0),
        }), { unidadesAtuais: 0, unidadesAnteriores: 0, produtosAnalisados: 0 }),
    };
}

module.exports = { obterDemonstracao, linhasExemplo };

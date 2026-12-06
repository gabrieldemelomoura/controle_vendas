const conexaoPadrao = require("./BancoModel");

const STATUS_VENDA_VALIDOS = "'aprovada', 'aprovado', 'paid', 'approved', 'delivered', 'closed', 'concluida', 'finalizada'";
const DIAS_PERMITIDOS = [7, 30, 90];
const MARKETPLACES_PERMITIDOS = new Set(["mercadolivre", "shopee", "amazon"]);

function dataSql(data) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, "0");
    const dia = String(data.getDate()).padStart(2, "0");
    return `${ano}-${mes}-${dia}`;
}

function obterPeriodos(dias = 7, agora = new Date()) {
    const periodoDias = DIAS_PERMITIDOS.includes(Number(dias)) ? Number(dias) : 7;
    const fimAtual = new Date(agora);
    fimAtual.setHours(0, 0, 0, 0);
    const inicioAtual = new Date(fimAtual);
    inicioAtual.setDate(inicioAtual.getDate() - periodoDias);
    const inicioAnterior = new Date(inicioAtual);
    inicioAnterior.setDate(inicioAnterior.getDate() - periodoDias);
    return {
        dias: periodoDias,
        inicioAtual: dataSql(inicioAtual),
        fimAtual: dataSql(fimAtual),
        inicioAnterior: dataSql(inicioAnterior),
        fimAnterior: dataSql(inicioAtual),
    };
}

function analisarProdutos(linhas, { limiteQueda = 30, minimoUnidadesBase = 3 } = {}) {
    const produtos = linhas.map((linha) => {
        const unidadesAtuais = Number(linha.unidades_atuais || 0);
        const unidadesAnteriores = Number(linha.unidades_anteriores || 0);
        const variacaoAbsoluta = unidadesAtuais - unidadesAnteriores;
        const variacaoPercentual = unidadesAnteriores > 0
            ? (variacaoAbsoluta / unidadesAnteriores) * 100
            : null;
        const alertaQueda = unidadesAnteriores >= minimoUnidadesBase &&
            variacaoPercentual !== null && variacaoPercentual <= -limiteQueda;
        let situacao = "estavel";
        if (alertaQueda) situacao = "queda";
        else if (unidadesAnteriores === 0 && unidadesAtuais > 0) situacao = "novo";
        else if (unidadesAnteriores === 0 && unidadesAtuais === 0) situacao = "sem_dados";
        else if (unidadesAnteriores < minimoUnidadesBase) situacao = "base_insuficiente";
        else if (variacaoAbsoluta > 0) situacao = "alta";
        else if (variacaoAbsoluta < 0) situacao = "queda_leve";
        return {
            ...linha,
            unidades_atuais: unidadesAtuais,
            unidades_anteriores: unidadesAnteriores,
            faturamento_atual: Number(linha.faturamento_atual || 0),
            faturamento_anterior: Number(linha.faturamento_anterior || 0),
            variacao_absoluta: variacaoAbsoluta,
            variacao_percentual: variacaoPercentual,
            alerta_queda: alertaQueda,
            situacao,
        };
    });

    produtos.sort((a, b) => {
        if (a.alerta_queda !== b.alerta_queda) return a.alerta_queda ? -1 : 1;
        const volumeA = a.unidades_atuais + a.unidades_anteriores;
        const volumeB = b.unidades_atuais + b.unidades_anteriores;
        return volumeB - volumeA || String(a.nome).localeCompare(String(b.nome), "pt-BR");
    });
    return produtos;
}

class AnaliseVendasModel {
    constructor(conexao = conexaoPadrao, agora = () => new Date()) {
        this.conexao = conexao;
        this.agora = agora;
    }

    async obterComparativo({ dias = 7, marketplace = "", configuracao = { quedaPercentual: 30, minimoUnidades: 3 } } = {}) {
        const periodos = obterPeriodos(dias, this.agora());
        const canal = MARKETPLACES_PERMITIDOS.has(String(marketplace).toLowerCase())
            ? String(marketplace).toLowerCase()
            : "";
        const filtroMarketplace = canal ? "AND mc.marketplace = ?" : "";
        const [linhas] = await this.conexao.execute(
            `SELECT p.id, p.sku, p.nome, p.ativo,
                    COALESCE(vendas.unidades_atuais, 0) AS unidades_atuais,
                    COALESCE(vendas.unidades_anteriores, 0) AS unidades_anteriores,
                    COALESCE(vendas.faturamento_atual, 0) AS faturamento_atual,
                    COALESCE(vendas.faturamento_anterior, 0) AS faturamento_anterior
             FROM produtos p
             LEFT JOIN (
                SELECT vi.produto_id,
                    SUM(CASE WHEN v.criado_no_marketplace_em >= ? AND v.criado_no_marketplace_em < ? THEN vi.quantidade ELSE 0 END) AS unidades_atuais,
                    SUM(CASE WHEN v.criado_no_marketplace_em >= ? AND v.criado_no_marketplace_em < ? THEN vi.quantidade ELSE 0 END) AS unidades_anteriores,
                    SUM(CASE WHEN v.criado_no_marketplace_em >= ? AND v.criado_no_marketplace_em < ? THEN vi.quantidade * vi.preco_unitario ELSE 0 END) AS faturamento_atual,
                    SUM(CASE WHEN v.criado_no_marketplace_em >= ? AND v.criado_no_marketplace_em < ? THEN vi.quantidade * vi.preco_unitario ELSE 0 END) AS faturamento_anterior
                FROM venda_itens vi
                INNER JOIN vendas v ON v.id = vi.venda_id
                INNER JOIN marketplace_contas mc ON mc.id = v.marketplace_conta_id
                WHERE v.criado_no_marketplace_em >= ? AND v.criado_no_marketplace_em < ?
                    AND v.status_normalizado IN (${STATUS_VENDA_VALIDOS})
                    ${filtroMarketplace}
                GROUP BY vi.produto_id
             ) AS vendas ON vendas.produto_id = p.id
             ORDER BY (COALESCE(vendas.unidades_atuais, 0) + COALESCE(vendas.unidades_anteriores, 0)) DESC, p.nome ASC`,
            [
                `${periodos.inicioAtual} 00:00:00`, `${periodos.fimAtual} 00:00:00`,
                `${periodos.inicioAnterior} 00:00:00`, `${periodos.fimAnterior} 00:00:00`,
                `${periodos.inicioAtual} 00:00:00`, `${periodos.fimAtual} 00:00:00`,
                `${periodos.inicioAnterior} 00:00:00`, `${periodos.fimAnterior} 00:00:00`,
                `${periodos.inicioAnterior} 00:00:00`, `${periodos.fimAtual} 00:00:00`,
                ...(canal ? [canal] : []),
            ]
        );

        const regrasAlerta = {
            limiteQueda: Number(configuracao.quedaPercentual) || 30,
            minimoUnidadesBase: Number(configuracao.minimoUnidades) || 3,
        };
        const produtos = analisarProdutos(linhas, regrasAlerta);
        return {
            periodos,
            marketplace: canal,
            configuracao: {
                quedaPercentual: regrasAlerta.limiteQueda,
                minimoUnidades: regrasAlerta.minimoUnidadesBase,
            },
            produtos,
            alertas: produtos.filter((produto) => produto.alerta_queda),
            totais: produtos.reduce((totais, produto) => ({
                unidadesAtuais: totais.unidadesAtuais + produto.unidades_atuais,
                unidadesAnteriores: totais.unidadesAnteriores + produto.unidades_anteriores,
                produtosAnalisados: totais.produtosAnalisados + (produto.unidades_atuais || produto.unidades_anteriores ? 1 : 0),
            }), { unidadesAtuais: 0, unidadesAnteriores: 0, produtosAnalisados: 0 }),
        };
    }

    async registrarAlertas({ dias = 7, marketplace = "", configuracao, usuarioId } = {}) {
        const comparativo = await this.obterComparativo({ dias, marketplace, configuracao });
        const { periodos, configuracao: regras } = comparativo;
        let registrados = 0;
        for (const alerta of comparativo.alertas) {
            if (!Number.isSafeInteger(Number(alerta.id)) || Number(alerta.id) < 1) continue;
            await this.conexao.execute(
                `INSERT INTO alertas_vendas (
                    produto_id, sku_snapshot, nome_snapshot, marketplace, dias,
                    inicio_periodo_atual, fim_periodo_atual,
                    inicio_periodo_anterior, fim_periodo_anterior,
                    unidades_anteriores, unidades_atuais, variacao_percentual,
                    queda_percentual, minimo_unidades, criado_por, atualizado_por
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    sku_snapshot = VALUES(sku_snapshot),
                    nome_snapshot = VALUES(nome_snapshot),
                    fim_periodo_atual = VALUES(fim_periodo_atual),
                    inicio_periodo_anterior = VALUES(inicio_periodo_anterior),
                    fim_periodo_anterior = VALUES(fim_periodo_anterior),
                    unidades_anteriores = VALUES(unidades_anteriores),
                    unidades_atuais = VALUES(unidades_atuais),
                    variacao_percentual = VALUES(variacao_percentual),
                    queda_percentual = VALUES(queda_percentual),
                    minimo_unidades = VALUES(minimo_unidades),
                    atualizado_por = VALUES(atualizado_por),
                    atualizado_em = CURRENT_TIMESTAMP`,
                [
                    alerta.id, alerta.sku, alerta.nome, comparativo.marketplace || "todos", periodos.dias,
                    periodos.inicioAtual, periodos.fimAtual,
                    periodos.inicioAnterior, periodos.fimAnterior,
                    alerta.unidades_anteriores, alerta.unidades_atuais, alerta.variacao_percentual,
                    regras.quedaPercentual, regras.minimoUnidades, usuarioId || null, usuarioId || null,
                ]
            );
            registrados += 1;
        }
        return { registrados, alertas: comparativo.alertas };
    }

    async obterHistorico({ limite = 50 } = {}) {
        const quantidade = Math.min(100, Math.max(1, Number(limite) || 50));
        try {
            const [linhas] = await this.conexao.execute(
                `SELECT id, produto_id, sku_snapshot, nome_snapshot, marketplace, dias,
                        inicio_periodo_atual, fim_periodo_atual,
                        inicio_periodo_anterior, fim_periodo_anterior,
                        unidades_anteriores, unidades_atuais, variacao_percentual,
                        queda_percentual, minimo_unidades, status,
                        identificado_em, atualizado_em
                 FROM alertas_vendas
                 ORDER BY CASE status WHEN 'novo' THEN 0 WHEN 'lido' THEN 1 ELSE 2 END,
                          identificado_em DESC, id DESC
                 LIMIT ?`,
                [quantidade]
            );
            return linhas;
        } catch (erro) {
            if (erro.code === "ER_NO_SUCH_TABLE" || erro.code === "ER_BAD_TABLE_ERROR") return [];
            throw erro;
        }
    }

    async atualizarStatusAlerta({ id, status, usuarioId }) {
        return this.conexao.execute(
            "UPDATE alertas_vendas SET status = ?, atualizado_por = ? WHERE id = ? AND status <> 'resolvido'",
            [status, usuarioId || null, id]
        );
    }
}

AnaliseVendasModel.obterPeriodos = obterPeriodos;
AnaliseVendasModel.analisarProdutos = analisarProdutos;
module.exports = AnaliseVendasModel;

const conexaoPadrao = require("./BancoModel");

class VendaModel {
    constructor(conexao = conexaoPadrao) {
        this.conexao = conexao;
    }

    montarFiltros(filtros = {}) {
        const clausulas = [];
        const parametros = [];
        if (filtros.busca) {
            clausulas.push("v.pedido_externo_id LIKE ?");
            parametros.push(`%${filtros.busca}%`);
        }
        if (filtros.status) {
            clausulas.push("v.status_normalizado = ?");
            parametros.push(filtros.status);
        }
        if (filtros.marketplace) {
            clausulas.push("mc.marketplace = ?");
            parametros.push(filtros.marketplace);
        }
        if (filtros.dataInicio) {
            clausulas.push("v.criado_no_marketplace_em >= ?");
            parametros.push(`${filtros.dataInicio} 00:00:00`);
        }
        if (filtros.dataFim) {
            clausulas.push("v.criado_no_marketplace_em < DATE_ADD(?, INTERVAL 1 DAY)");
            parametros.push(`${filtros.dataFim} 00:00:00`);
        }
        return { sql: clausulas.length ? `WHERE ${clausulas.join(" AND ")}` : "", parametros };
    }

    async listar({ pagina = 1, limite = 20, ...filtros } = {}) {
        const { sql, parametros } = this.montarFiltros(filtros);
        const deslocamento = (pagina - 1) * limite;
        const [vendas] = await this.conexao.execute(
            `SELECT v.id, v.pedido_externo_id, v.status_normalizado, v.status_marketplace,
                    v.moeda, v.criado_no_marketplace_em, v.aprovado_no_marketplace_em,
                    v.valor_itens_bruto, v.valor_frete_cliente, v.valor_total_bruto,
                    v.valor_liquido_marketplace, mc.marketplace, mc.nome_exibicao,
                    COALESCE(itens.quantidade_itens, 0) AS quantidade_itens,
                    COALESCE(itens.unidades, 0) AS unidades
             FROM vendas v
             INNER JOIN marketplace_contas mc ON mc.id = v.marketplace_conta_id
             LEFT JOIN (
                SELECT venda_id, COUNT(*) AS quantidade_itens, SUM(quantidade) AS unidades
                FROM venda_itens GROUP BY venda_id
             ) AS itens ON itens.venda_id = v.id
             ${sql}
             ORDER BY v.criado_no_marketplace_em DESC, v.id DESC
             LIMIT ? OFFSET ?`,
            [...parametros, limite, deslocamento]
        );
        const [[contagem]] = await this.conexao.execute(
            `SELECT COUNT(*) AS total,
                    COALESCE(SUM(v.valor_total_bruto), 0) AS faturamento,
                    COALESCE(SUM(v.valor_liquido_marketplace), 0) AS liquido_marketplace
             FROM vendas v
             INNER JOIN marketplace_contas mc ON mc.id = v.marketplace_conta_id
             ${sql}`,
            parametros
        );
        return {
            vendas: vendas.map((venda) => ({
                ...venda,
                quantidade_itens: Number(venda.quantidade_itens || 0),
                unidades: Number(venda.unidades || 0),
            })),
            total: Number(contagem.total || 0),
            faturamento: Number(contagem.faturamento || 0),
            liquidoMarketplace: Number(contagem.liquido_marketplace || 0),
        };
    }

    async buscarPorId(id) {
        const [vendas] = await this.conexao.execute(
            `SELECT v.id, v.pedido_externo_id, v.status_normalizado, v.status_marketplace,
                    v.moeda, v.criado_no_marketplace_em, v.aprovado_no_marketplace_em,
                    v.atualizado_no_marketplace_em, v.valor_itens_bruto,
                    v.valor_frete_cliente, v.valor_total_bruto, v.valor_liquido_marketplace,
                    v.sincronizado_em, mc.marketplace, mc.nome_exibicao
             FROM vendas v
             INNER JOIN marketplace_contas mc ON mc.id = v.marketplace_conta_id
             WHERE v.id = ? LIMIT 1`,
            [id]
        );
        if (!vendas[0]) return null;

        const [itens] = await this.conexao.execute(
            `SELECT vi.id, vi.produto_id, vi.anuncio_id, vi.item_externo_id,
                    vi.sku_snapshot, vi.nome_produto_snapshot, vi.quantidade,
                    vi.preco_unitario, vi.custo_unitario_snapshot,
                    (vi.quantidade * vi.preco_unitario) AS total_item
             FROM venda_itens vi WHERE vi.venda_id = ? ORDER BY vi.id ASC`,
            [id]
        );
        const [lancamentos] = await this.conexao.execute(
            `SELECT id, categoria, origem, descricao, valor, referencia_externa, ocorrido_em
             FROM venda_lancamentos WHERE venda_id = ? ORDER BY ocorrido_em ASC, id ASC`,
            [id]
        );
        return { venda: vendas[0], itens, lancamentos };
    }
}

module.exports = VendaModel;

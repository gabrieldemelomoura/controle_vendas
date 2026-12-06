const conexaoPadrao = require("./BancoModel");

const PADRAO = Object.freeze({ quedaPercentual: 30, minimoUnidades: 3 });

class ConfiguracaoAlertaModel {
    constructor(conexao = conexaoPadrao) {
        this.conexao = conexao;
    }

    async obter() {
        let linhas;
        try {
            [linhas] = await this.conexao.execute(
                "SELECT queda_percentual, minimo_unidades FROM configuracoes_alerta_vendas WHERE id = 1 LIMIT 1"
            );
        } catch (erro) {
            // A análise continua usando os padrões se a migration local ainda não foi aplicada.
            if (erro.code === "ER_NO_SUCH_TABLE" || erro.code === "ER_BAD_TABLE_ERROR") return { ...PADRAO };
            throw erro;
        }
        const linha = linhas[0];
        if (!linha) return { ...PADRAO };
        return {
            quedaPercentual: Number(linha.queda_percentual),
            minimoUnidades: Number(linha.minimo_unidades),
        };
    }

    async salvar({ quedaPercentual, minimoUnidades, atualizadoPor }) {
        return this.conexao.execute(
            `UPDATE configuracoes_alerta_vendas
             SET queda_percentual = ?, minimo_unidades = ?, atualizado_por = ?
             WHERE id = 1`,
            [quedaPercentual, minimoUnidades, atualizadoPor]
        );
    }
}

ConfiguracaoAlertaModel.PADRAO = PADRAO;
module.exports = ConfiguracaoAlertaModel;

const AnaliseVendasModel = require("../model/AnaliseVendasModel");
const { obterDemonstracao } = require("../services/AnaliseVendasDemonstracao");
const { exigirLogin } = require("../middlewares/Autenticacao");

const PERIODOS_PERMITIDOS = [7, 30, 90];
const CANAIS_PERMITIDOS = new Set(["mercadolivre", "shopee", "amazon"]);

class AnaliseVendasController {
    constructor(app, analiseModel = new AnaliseVendasModel(), demonstracaoProvider = obterDemonstracao) {
        this.app = app;
        this.analiseModel = analiseModel;
        this.demonstracaoProvider = demonstracaoProvider;
        this.configurarRotas();
    }

    configurarRotas() {
        this.app.get("/relatorios", exigirLogin, this.listar);
    }

    listar = async (req, res) => {
        const diasEntrada = Number(req.query.dias);
        const dias = PERIODOS_PERMITIDOS.includes(diasEntrada) ? diasEntrada : 7;
        const canalEntrada = String(req.query.marketplace || "").toLowerCase();
        const marketplace = CANAIS_PERMITIDOS.has(canalEntrada) ? canalEntrada : "";
        const modoDesenvolvimento = process.env.NODE_ENV === "development";
        const demonstracao = modoDesenvolvimento && req.query.demo === "1";
        const base = {
            usuario: req.session.usuario,
            activePage: "relatorios",
            csrfToken: res.locals?.csrfToken,
            dias,
            marketplace,
            demonstracao,
            modoDesenvolvimento,
        };
        try {
            const dados = demonstracao
                ? this.demonstracaoProvider({ dias, marketplace })
                : await this.analiseModel.obterComparativo({ dias, marketplace });
            return res.render("Relatorios/analise-vendas", { ...base, ...dados, erro: null });
        } catch (erro) {
            console.error("Erro ao carregar análise de vendas:", erro.code || erro.name || "ERRO");
            return res.status(500).render("Relatorios/analise-vendas", {
                ...base,
                demonstracao: false,
                periodos: null,
                produtos: [],
                alertas: [],
                totais: { unidadesAtuais: 0, unidadesAnteriores: 0, produtosAnalisados: 0 },
                erro: "Não foi possível carregar a análise. Confira a conexão e a sincronização de vendas.",
            });
        }
    };
}

module.exports = AnaliseVendasController;

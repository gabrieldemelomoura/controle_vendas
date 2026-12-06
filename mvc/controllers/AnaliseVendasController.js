const AnaliseVendasModel = require("../model/AnaliseVendasModel");
const ConfiguracaoAlertaModel = require("../model/ConfiguracaoAlertaModel");
const { obterDemonstracao } = require("../services/AnaliseVendasDemonstracao");
const { exigirLogin } = require("../middlewares/Autenticacao");
const { validarTokenCsrf } = require("../middlewares/Csrf");

const PERIODOS_PERMITIDOS = [7, 30, 90];
const CANAIS_PERMITIDOS = new Set(["mercadolivre", "shopee", "amazon"]);

class AnaliseVendasController {
    constructor(app, analiseModel = new AnaliseVendasModel(), demonstracaoProvider = obterDemonstracao, configuracaoModel = new ConfiguracaoAlertaModel()) {
        this.app = app;
        this.analiseModel = analiseModel;
        this.demonstracaoProvider = demonstracaoProvider;
        this.configuracaoModel = configuracaoModel;
        this.configurarRotas();
    }

    configurarRotas() {
        this.app.get("/relatorios", exigirLogin, this.listar);
        this.app.post("/relatorios/alertas/registrar", exigirLogin, validarTokenCsrf, this.registrarAlertas);
        this.app.post("/relatorios/alertas/:id/status", exigirLogin, validarTokenCsrf, this.atualizarStatusAlerta);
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
            erroHistorico: req.query.historico === "erro",
            configuracao: ConfiguracaoAlertaModel.PADRAO,
            demonstracao,
            modoDesenvolvimento,
        };
        try {
            const configuracao = await this.configuracaoModel.obter();
            base.configuracao = configuracao;
            const dados = demonstracao
                ? this.demonstracaoProvider({ dias, marketplace, configuracao })
                : await this.analiseModel.obterComparativo({ dias, marketplace, configuracao });
            const alertasHistorico = typeof this.analiseModel.obterHistorico === "function"
                ? await this.analiseModel.obterHistorico({ limite: 50 })
                : [];
            const quantidadeRegistrada = Number(req.query.quantidade);
            const sucessoHistorico = req.query.historico === "registrado"
                ? `${Number.isFinite(quantidadeRegistrada) ? quantidadeRegistrada : 0} alerta(s) registrados/atualizados no histórico.`
                : req.query.historico === "status" ? "Status do alerta atualizado." : null;
            return res.render("Relatorios/analise-vendas", {
                ...base, ...dados, alertasHistorico, sucessoHistorico, erro: null,
            });
        } catch (erro) {
            console.error("Erro ao carregar análise de vendas:", erro.code || erro.name || "ERRO");
            return res.status(500).render("Relatorios/analise-vendas", {
                ...base,
                configuracao: ConfiguracaoAlertaModel.PADRAO,
                demonstracao: false,
                periodos: null,
                produtos: [],
                alertas: [],
                alertasHistorico: [],
                sucessoHistorico: null,
                totais: { unidadesAtuais: 0, unidadesAnteriores: 0, produtosAnalisados: 0 },
                erro: "Não foi possível carregar a análise. Confira a conexão e a sincronização de vendas.",
            });
        }
    };

    registrarAlertas = async (req, res) => {
        const diasEntrada = Number(req.body.dias);
        const dias = PERIODOS_PERMITIDOS.includes(diasEntrada) ? diasEntrada : 7;
        const canalEntrada = String(req.body.marketplace || "").toLowerCase();
        const marketplace = CANAIS_PERMITIDOS.has(canalEntrada) ? canalEntrada : "";
        try {
            const configuracao = await this.configuracaoModel.obter();
            const resultado = await this.analiseModel.registrarAlertas({
                dias, marketplace, configuracao, usuarioId: req.session.usuario.id,
            });
            return res.redirect(`/relatorios?dias=${dias}&marketplace=${encodeURIComponent(marketplace)}&historico=registrado&quantidade=${resultado.registrados}`);
        } catch (erro) {
            console.error("Erro ao registrar histórico de alertas:", erro.code || erro.name || "ERRO");
            return res.status(500).redirect(`/relatorios?dias=${dias}&marketplace=${encodeURIComponent(marketplace)}&historico=erro`);
        }
    };

    atualizarStatusAlerta = async (req, res) => {
        const id = Number(req.params.id);
        const status = String(req.body.status || "");
        const diasEntrada = Number(req.body.dias);
        const dias = PERIODOS_PERMITIDOS.includes(diasEntrada) ? diasEntrada : 7;
        const canalEntrada = String(req.body.marketplace || "").toLowerCase();
        const marketplace = CANAIS_PERMITIDOS.has(canalEntrada) ? canalEntrada : "";
        if (!Number.isSafeInteger(id) || id < 1 || !["lido", "resolvido"].includes(status)) {
            return res.status(400).redirect(`/relatorios?dias=${dias}&marketplace=${encodeURIComponent(marketplace)}&historico=erro`);
        }
        try {
            await this.analiseModel.atualizarStatusAlerta({ id, status, usuarioId: req.session.usuario.id });
            return res.redirect(`/relatorios?dias=${dias}&marketplace=${encodeURIComponent(marketplace)}&historico=status`);
        } catch (erro) {
            console.error("Erro ao atualizar status do alerta:", erro.code || erro.name || "ERRO");
            return res.status(500).redirect(`/relatorios?dias=${dias}&marketplace=${encodeURIComponent(marketplace)}&historico=erro`);
        }
    };
}

module.exports = AnaliseVendasController;

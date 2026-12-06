const ConfiguracaoAlertaModel = require("../model/ConfiguracaoAlertaModel");
const { exigirLogin, exigirAdmin } = require("../middlewares/Autenticacao");
const { validarTokenCsrf } = require("../middlewares/Csrf");

class ConfiguracaoAlertaController {
    constructor(app, model = new ConfiguracaoAlertaModel()) {
        this.app = app;
        this.model = model;
        this.configurarRotas();
    }

    configurarRotas() {
        this.app.get("/admin/configuracoes/alertas", exigirLogin, exigirAdmin, this.exibir);
        this.app.post("/admin/configuracoes/alertas", exigirLogin, exigirAdmin, validarTokenCsrf, this.salvar);
    }

    renderizar(res, usuario, { configuracao, erro = null, sucesso = null, status = 200 } = {}) {
        return res.status(status).render("Admin/configuracao-alertas", {
            usuario,
            activePage: "configuracoes-alertas",
            csrfToken: res.locals?.csrfToken,
            configuracao,
            erro,
            sucesso,
        });
    }

    exibir = async (req, res) => {
        try {
            const configuracao = await this.model.obter();
            return this.renderizar(res, req.session.usuario, {
                configuracao,
                sucesso: req.query.salvo === "1" ? "Configuração dos alertas salva." : null,
            });
        } catch (erro) {
            console.error("Erro ao carregar configuração de alertas:", erro.code || erro.name || "ERRO");
            return this.renderizar(res, req.session.usuario, {
                configuracao: ConfiguracaoAlertaModel.PADRAO,
                erro: "Não foi possível carregar a configuração. Verifique se a migration 003 foi aplicada.",
                status: 500,
            });
        }
    };

    salvar = async (req, res) => {
        const quedaPercentual = Number(req.body.quedaPercentual);
        const minimoUnidades = Number(req.body.minimoUnidades);
        const configuracao = { quedaPercentual, minimoUnidades };

        if (!Number.isInteger(quedaPercentual) || quedaPercentual < 5 || quedaPercentual > 90) {
            return this.renderizar(res, req.session.usuario, {
                configuracao,
                erro: "O percentual de queda deve ser um número inteiro entre 5 e 90.",
                status: 400,
            });
        }
        if (!Number.isInteger(minimoUnidades) || minimoUnidades < 1 || minimoUnidades > 1000) {
            return this.renderizar(res, req.session.usuario, {
                configuracao,
                erro: "A base mínima deve ser um número inteiro entre 1 e 1000 unidades.",
                status: 400,
            });
        }

        try {
            await this.model.salvar({ ...configuracao, atualizadoPor: req.session.usuario.id });
            return res.redirect("/admin/configuracoes/alertas?salvo=1");
        } catch (erro) {
            console.error("Erro ao salvar configuração de alertas:", erro.code || erro.name || "ERRO");
            return this.renderizar(res, req.session.usuario, {
                configuracao,
                erro: "Não foi possível salvar a configuração. Verifique se a migration 003 foi aplicada.",
                status: 500,
            });
        }
    };
}

module.exports = ConfiguracaoAlertaController;

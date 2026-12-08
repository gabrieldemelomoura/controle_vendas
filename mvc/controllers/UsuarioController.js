const UsuarioModel = require("../model/UsuarioModel");
const { exigirLogin, exigirAdmin } = require("../middlewares/Autenticacao");
const { validarTokenCsrf } = require("../middlewares/Csrf");

class UsuarioController {
    constructor(app, usuarioModel = new UsuarioModel()) {
        this.app = app;
        this.usuarioModel = usuarioModel;
        this.configurarRotas();
    }

    configurarRotas() {
        this.app.get("/admin/usuarios", exigirLogin, exigirAdmin, this.listar);
        this.app.post("/admin/usuarios/:id/aprovar", exigirLogin, exigirAdmin, validarTokenCsrf, this.aprovar);
        this.app.post("/admin/usuarios/:id/rejeitar", exigirLogin, exigirAdmin, validarTokenCsrf, this.rejeitar);
        this.app.post("/admin/usuarios/:id/perfil", exigirLogin, exigirAdmin, validarTokenCsrf, this.atualizarPerfil);
        this.app.post("/admin/usuarios/:id/inativar", exigirLogin, exigirAdmin, validarTokenCsrf, this.inativar);
        this.app.post("/admin/usuarios/:id/reativar", exigirLogin, exigirAdmin, validarTokenCsrf, this.reativar);
    }

    listar = async (req, res) => {
        try {
            const usuarios = await this.usuarioModel.listar();
            const mensagens = {
                inativado: "Usuário inativado. O acesso dele foi bloqueado.",
                reativado: "Usuário reativado.",
                aprovado: "Solicitação aprovada. O usuário já pode entrar.",
                rejeitado: "Solicitação rejeitada.",
                erro: "A solicitação não está mais pendente.",
                "perfil-admin": "Usuário promovido a administrador. As sessões existentes foram encerradas.",
                "perfil-usuario": "Perfil alterado para usuário. As sessões existentes foram encerradas.",
                "ultimo-admin": "Não é possível rebaixar o último administrador ativo.",
                "perfil-invalido": "O perfil solicitado não é válido.",
                "perfil-proprio": "Você não pode alterar o perfil da sua própria conta.",
                "perfil-inativo": "Somente contas aprovadas e ativas podem mudar de perfil.",
                "perfil-erro": "Não foi possível alterar o perfil. Confira o estado da conta e tente novamente.",
            };
            return res.render("Admin/usuarios", {
                usuarios,
                usuarioAtualId: Number(req.session.usuario.id),
                usuario: req.session.usuario,
                sucesso: mensagens[req.query.status] || null,
                erro: null,
            });
        } catch (erro) {
            console.error("Erro ao listar usuários:", erro.code || erro.name || "ERRO");
            return res.status(500).send("Não foi possível carregar a lista de usuários.");
        }
    };

    inativar = async (req, res) => this.alterarEstado(req, res, 0);
    reativar = async (req, res) => this.alterarEstado(req, res, 1);

    aprovar = async (req, res) => this.decidirSolicitacao(req, res, "aprovado");
    rejeitar = async (req, res) => this.decidirSolicitacao(req, res, "rejeitado");

    atualizarPerfil = async (req, res) => {
        const id = Number(req.params.id);
        const perfil = req.body?.perfil;
        if (!Number.isSafeInteger(id) || id < 1) return res.redirect("/admin/usuarios");
        if (!["admin", "usuario"].includes(perfil)) return res.redirect("/admin/usuarios?status=perfil-invalido");
        if (id === Number(req.session.usuario.id)) return res.redirect("/admin/usuarios?status=perfil-proprio");

        try {
            const resultado = await this.usuarioModel.alterarPerfil(id, perfil, req.session.usuario.id);
            if (!resultado.alterado) {
                const status = resultado.motivo === "ultimo_admin" ? "ultimo-admin" :
                    resultado.motivo === "propria_conta" ? "perfil-proprio" :
                    resultado.motivo === "conta_inativa" ? "perfil-inativo" : "perfil-erro";
                return res.redirect(`/admin/usuarios?status=${status}`);
            }
            return res.redirect(`/admin/usuarios?status=perfil-${perfil}`);
        } catch (erro) {
            console.error("Erro ao alterar perfil de usuário:", erro.code || erro.name || "ERRO");
            return res.status(500).send("Não foi possível alterar o perfil do usuário.");
        }
    };

    decidirSolicitacao = async (req, res, decisao) => {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id < 1) return res.redirect("/admin/usuarios");
        try {
            const decidido = await this.usuarioModel.decidirSolicitacao(id, decisao);
            if (!decidido) return res.redirect("/admin/usuarios?status=erro");
            return res.redirect(`/admin/usuarios?status=${decisao}`);
        } catch (erro) {
            console.error("Erro ao decidir solicitação:", erro.code || erro.name || "ERRO");
            return res.status(500).send("Não foi possível processar a solicitação.");
        }
    };

    alterarEstado = async (req, res, ativo) => {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id < 1) return res.redirect("/admin/usuarios");
        if (id === Number(req.session.usuario.id) && ativo === 0) {
            return res.status(400).send("Você não pode inativar sua própria conta.");
        }

        try {
            const resultado = await this.usuarioModel.alterarAtivo(id, ativo);
            if (!resultado.alterado && resultado.motivo === "ultimo_admin") {
                return res.status(409).send("Não é possível inativar o último administrador ativo.");
            }
            const status = ativo ? "reativado" : "inativado";
            return res.redirect(`/admin/usuarios?status=${status}`);
        } catch (erro) {
            console.error("Erro ao alterar estado do usuário:", erro.code || erro.name || "ERRO");
            return res.status(500).send("Não foi possível alterar o estado do usuário.");
        }
    };
}

module.exports = UsuarioController;

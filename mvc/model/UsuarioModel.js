const conexaoPadrao = require("./BancoModel");

class UsuarioModel {
    constructor(conexao = conexaoPadrao) {
        this.conexao = conexao;
    }

    async listar() {
        const [usuarios] = await this.conexao.execute(
            `SELECT id, nome, usuario, perfil, ativo, status_aprovacao
            FROM usuarios ORDER BY nome ASC`
        );
        return usuarios;
    }

    async decidirSolicitacao(id, decisao) {
        if (!["aprovado", "rejeitado"].includes(decisao)) throw new TypeError("Decisão inválida.");
        const conexao = await this.conexao.getConnection();
        try {
            await conexao.beginTransaction();
            const [alvos] = await conexao.execute(
                `SELECT id FROM usuarios WHERE id = ? AND status_aprovacao = 'pendente' FOR UPDATE`, [id]
            );
            if (!alvos.length) {
                await conexao.rollback();
                return false;
            }
            await conexao.execute(
                `UPDATE usuarios SET status_aprovacao = ?, ativo = ?, versao_sessao = versao_sessao + 1 WHERE id = ?`,
                [decisao, decisao === "aprovado" ? 1 : 0, id]
            );
            await conexao.commit();
            return true;
        } catch (erro) {
            await conexao.rollback();
            throw erro;
        } finally {
            conexao.release();
        }
    }

    async alterarPerfil(id, perfil, adminAtualId) {
        if (!["admin", "usuario"].includes(perfil)) throw new TypeError("Perfil inválido.");
        if (Number(id) === Number(adminAtualId)) return { alterado: false, motivo: "propria_conta" };

        const conexao = await this.conexao.getConnection();
        try {
            await conexao.beginTransaction();
            const [alvos] = await conexao.execute(
                `SELECT id, perfil, ativo, status_aprovacao FROM usuarios WHERE id = ? FOR UPDATE`, [id]
            );
            const alvo = alvos[0];
            if (!alvo) {
                await conexao.rollback();
                return { alterado: false, motivo: "nao_encontrado" };
            }
            if (Number(alvo.ativo) !== 1 || alvo.status_aprovacao !== "aprovado") {
                await conexao.rollback();
                return { alterado: false, motivo: "conta_inativa" };
            }
            if (alvo.perfil === perfil) {
                await conexao.rollback();
                return { alterado: false, motivo: "sem_alteracao" };
            }

            if (perfil === "usuario" && alvo.perfil === "admin") {
                const [adminsAtivos] = await conexao.execute(
                    `SELECT id FROM usuarios WHERE perfil = 'admin' AND ativo = 1 AND status_aprovacao = 'aprovado' FOR UPDATE`
                );
                if (adminsAtivos.length <= 1) {
                    await conexao.rollback();
                    return { alterado: false, motivo: "ultimo_admin" };
                }
            }

            const [resultado] = await conexao.execute(
                `UPDATE usuarios SET perfil = ?, versao_sessao = versao_sessao + 1 WHERE id = ? AND ativo = 1 AND status_aprovacao = 'aprovado'`,
                [perfil, id]
            );
            await conexao.commit();
            return { alterado: resultado.affectedRows > 0, motivo: null };
        } catch (erro) {
            await conexao.rollback();
            throw erro;
        } finally {
            conexao.release();
        }
    }

    async alterarAtivo(id, ativo) {
        const conexao = await this.conexao.getConnection();
        try {
            await conexao.beginTransaction();
            const [alvo] = await conexao.execute(
                `SELECT id, perfil, ativo, status_aprovacao FROM usuarios WHERE id = ? FOR UPDATE`,
                [id]
            );
            if (!alvo.length) {
                await conexao.rollback();
                return { alterado: false, motivo: "nao_encontrado" };
            }

            if (ativo === 0 && Number(alvo[0].ativo) === 1 && alvo[0].perfil === "admin") {
                const [admins] = await conexao.execute(
                    `SELECT id FROM usuarios WHERE perfil = 'admin' AND ativo = 1 AND status_aprovacao = 'aprovado' FOR UPDATE`
                );
                if (admins.length <= 1) {
                    await conexao.rollback();
                    return { alterado: false, motivo: "ultimo_admin" };
                }
            }

            const [resultado] = await conexao.execute(
                `UPDATE usuarios SET ativo = ?, status_aprovacao = IF(? = 1 AND status_aprovacao = 'rejeitado', 'aprovado', IF(status_aprovacao = 'pendente' AND ? = 0, 'rejeitado', status_aprovacao)) WHERE id = ?`,
                [ativo, ativo, ativo, id]
            );
            await conexao.commit();
            return { alterado: resultado.affectedRows > 0, motivo: null };
        } catch (erro) {
            await conexao.rollback();
            throw erro;
        } finally {
            conexao.release();
        }
    }
}

module.exports = UsuarioModel;

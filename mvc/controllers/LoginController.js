const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");
const { rateLimit } = require("express-rate-limit");
const LoginModel = require("../model/LoginModel");
const EmailService = require("../services/EmailService");
const LoginProtectionService = require("../services/LoginProtectionService");
const TurnstileService = require("../services/TurnstileService");
const { validarTokenCsrf } = require("../middlewares/Csrf");

class LoginController {
    constructor(app, loginModel = new LoginModel(), emailService = new EmailService(), protecao = new LoginProtectionService(), captchaService = new TurnstileService()) {
        this.app = app;
        this.loginModel = loginModel;
        this.emailService = emailService;
        this.protecao = protecao;
        this.captchaService = captchaService;
        this.configurarRotas();
    }

    configurarRotas() {
        const limitarLogin = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
        const limitarCadastro = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });
        const limitarRecuperacao = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });

        this.app.get("/", (req, res) => res.redirect("/login"));
        this.app.post("/logout", validarTokenCsrf, this.sair);
        this.app.get("/login", this.exibirLogin);
        this.app.post("/login", limitarLogin, validarTokenCsrf, this.autenticar);
        this.app.get("/cadastro", this.exibirCadastro);
        this.app.post("/cadastro", limitarCadastro, validarTokenCsrf, this.cadastrar);
        this.app.get("/recuperar-senha", this.exibirSolicitacaoRedefinicao);
        this.app.post("/recuperar-senha", limitarRecuperacao, validarTokenCsrf, this.solicitarRedefinicao);
        this.app.get("/redefinir-senha", this.exibirRedefinicao);
        this.app.post("/redefinir-senha", limitarRecuperacao, validarTokenCsrf, this.redefinirSenha);
    }

    exibirLogin = (req, res) => res.render("Login/login", {
        erro: null, aba: "login", captchaRequired: false,
        captchaCadastro: this.captchaService.disponivel,
        captchaSiteKey: this.captchaService.siteKey, usuarioDigitado: "",
    });

    renderizarLogin = (res, { erro, status = 401, captchaRequired = false, usuarioDigitado = "" }) =>
        res.status(status).render("Login/login", {
            erro, aba: "login", captchaRequired,
            captchaCadastro: this.captchaService.disponivel,
            captchaSiteKey: this.captchaService.siteKey,
            usuarioDigitado, csrfToken: res.locals?.csrfToken,
        });

    sair = (req, res) => {
        const encerrar = (erro) => {
            res.clearCookie("connect.sid", { path: "/" });
            if (erro) {
                console.error("Erro ao encerrar sessão:", erro.code || erro.name || "ERRO");
                return res.status(500).send("Não foi possível encerrar a sessão. Tente novamente.");
            }
            return res.redirect(303, "/login");
        };

        if (!req.session) return encerrar(null);
        return req.session.destroy(encerrar);
    };

    exibirCadastro = (req, res) => res.render("Login/login", {
        erro: null, aba: "cadastro", captchaRequired: false, captchaCadastro: this.captchaService.disponivel,
        captchaSiteKey: this.captchaService.siteKey, usuarioDigitado: "",
    });

    autenticar = async (req, res) => {
        const usuario = String(req.body?.usuario || "").trim().toLowerCase();
        const senha = req.body?.senha;
        const senhaComTamanhoAceitavel = typeof senha === "string" && Buffer.byteLength(senha, "utf8") <= 72;
        if (!usuario || usuario.length > 150 || !senhaComTamanhoAceitavel) {
            return this.renderizarLogin(res, { erro: "Usuário ou senha inválidos.", status: 401, usuarioDigitado: usuario.slice(0, 150) });
        }

        const avaliacao = this.protecao.avaliar({
            req,
            identifier: usuario,
            honeypot: req.body?.website,
        });
        if (avaliacao.risco === "alto") {
            res.set?.("Retry-After", "60");
            return this.renderizarLogin(res, {
                erro: "Não foi possível validar esta tentativa. Aguarde um minuto e tente novamente.",
                status: 429,
                usuarioDigitado: usuario,
            });
        }

        if (avaliacao.risco === "medio") {
            if (this.captchaService.disponivel) {
                const tokenCaptcha = req.body?.["cf-turnstile-response"];
                if (typeof tokenCaptcha !== "string" || !tokenCaptcha) {
                    return this.renderizarLogin(res, {
                        erro: "Para proteger sua conta, confirme a verificação adicional e tente novamente.",
                        status: 428,
                        captchaRequired: true,
                        usuarioDigitado: usuario,
                    });
                }
                const captchaValido = await this.captchaService.verificar(tokenCaptcha, req.ip);
                if (!captchaValido) {
                    return this.renderizarLogin(res, {
                        erro: "A verificação expirou ou não foi concluída. Faça-a novamente.",
                        status: 403,
                        captchaRequired: true,
                        usuarioDigitado: usuario,
                    });
                }
            } else if (process.env.NODE_ENV === "production") {
                return this.renderizarLogin(res, {
                    erro: "A verificação de segurança está indisponível. Tente novamente mais tarde.",
                    status: 503,
                    usuarioDigitado: usuario,
                });
            }
        }

        if (!this.protecao.adquirirCapacidade()) {
            res.set?.("Retry-After", "3");
            return this.renderizarLogin(res, {
                erro: "O sistema está recebendo muitas tentativas agora. Aguarde alguns segundos e tente novamente.",
                status: 429,
                usuarioDigitado: usuario,
            });
        }

        try {
            const usuarioEncontrado = await this.loginModel.buscarPorUsuario(usuario);
            const senhaValida = usuarioEncontrado && Number(usuarioEncontrado.ativo) === 1 && usuarioEncontrado.status_aprovacao === "aprovado" &&
                await bcrypt.compare(senha, usuarioEncontrado.senha_hash);
            if (!senhaValida) {
                this.protecao.registrarFalha(avaliacao.chaveConta);
                return this.renderizarLogin(res, { erro: "Usuário ou senha inválidos.", status: 401, usuarioDigitado: usuario });
            }

            this.protecao.registrarSucesso(avaliacao.chaveConta, res);
            await this.iniciarSessao(req, usuarioEncontrado);
            return res.redirect("/home");
        } catch (erro) {
            console.error("Erro ao autenticar:", erro.code || erro.name || "ERRO");
            return this.renderizarLogin(res, { erro: "Ocorreu um erro ao tentar entrar.", status: 500, usuarioDigitado: usuario });
        } finally {
            this.protecao.liberarCapacidade();
        }
    };

    cadastrar = async (req, res) => {
        try {
            const nome = String(req.body?.nome || "").trim();
            const usuario = String(req.body?.usuario || "").trim().toLowerCase();
            const senha = req.body?.senha;
            if (!nome || !usuario || typeof senha !== "string") {
                return res.status(400).render("Login/login", { erro: "Preencha todos os campos para criar sua conta.", aba: "cadastro", captchaCadastro: this.captchaService.disponivel, captchaSiteKey: this.captchaService.siteKey });
            }

            const emailValido = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(usuario);
            const tamanhoSenha = Buffer.byteLength(senha, "utf8");
            if (nome.length > 100 || usuario.length > 150 || !emailValido) {
                return res.status(400).render("Login/login", { erro: "Confira o nome e informe um e-mail válido.", aba: "cadastro", captchaCadastro: this.captchaService.disponivel, captchaSiteKey: this.captchaService.siteKey });
            }
            if (tamanhoSenha < 8 || tamanhoSenha > 72) {
                return res.status(400).render("Login/login", { erro: "A senha deve ter entre 8 e 72 bytes.", aba: "cadastro", captchaCadastro: this.captchaService.disponivel, captchaSiteKey: this.captchaService.siteKey });
            }

            if (process.env.NODE_ENV === "production" && !this.captchaService.disponivel) {
                return res.status(503).render("Login/login", { erro: "O cadastro está temporariamente indisponível. Tente novamente mais tarde.", aba: "cadastro", captchaCadastro: false, captchaSiteKey: "" });
            }
            if (this.captchaService.disponivel) {
                const captcha = req.body?.["cf-turnstile-response"];
                if (typeof captcha !== "string" || !(await this.captchaService.verificar(captcha, req.ip, "cadastro"))) {
                    return res.status(403).render("Login/login", { erro: "Conclua a verificação de segurança para enviar o cadastro.", aba: "cadastro", captchaCadastro: true, captchaSiteKey: this.captchaService.siteKey, csrfToken: res.locals?.csrfToken });
                }
            }

            const senhaHash = await bcrypt.hash(senha, 12);
            await this.loginModel.criarUsuario(nome, usuario, senhaHash);
            const base = process.env.APP_BASE_URL || (process.env.NODE_ENV === "production" ? null : `http://localhost:${process.env.PORT || 3000}`);
            if (process.env.ADMIN_NOTIFICATION_EMAIL && base) {
                const url = new URL("/admin/usuarios?status=pendentes", base).toString();
                const destinatarios = [...new Set(
                    process.env.ADMIN_NOTIFICATION_EMAIL.split(/[;,]/).map((email) => email.trim()).filter(Boolean)
                )];
                for (const [indice, destinatario] of destinatarios.entries()) {
                    try {
                        await this.emailService.enviarAvisoCadastro(destinatario, nome, usuario, url);
                    } catch (erroEmail) {
                        console.error(`Aviso de novo cadastro não enviado ao destinatário ${indice + 1}:`, erroEmail.code || erroEmail.name || "ERRO");
                    }
                }
            }
            return res.status(202).render("Login/login", {
                erro: null, aba: "login", captchaRequired: false, captchaCadastro: this.captchaService.disponivel, captchaSiteKey: this.captchaService.siteKey,
                usuarioDigitado: "", mensagem: "Solicitação recebida. Um administrador analisará seu acesso. Você poderá entrar após a aprovação.",
            });
        } catch (erro) {
            if (erro.code === "ER_DUP_ENTRY") {
                return res.status(409).render("Login/login", { erro: "Já existe uma conta cadastrada com esse e-mail.", aba: "cadastro", captchaCadastro: this.captchaService.disponivel, captchaSiteKey: this.captchaService.siteKey });
            }
            console.error("Erro ao cadastrar usuário:", erro.code || erro.name || "ERRO");
            return res.status(500).render("Login/login", { erro: "Não foi possível criar a conta. Tente novamente.", aba: "cadastro", captchaCadastro: this.captchaService.disponivel, captchaSiteKey: this.captchaService.siteKey });
        }
    };

    exibirSolicitacaoRedefinicao = (req, res) => res.render("Login/recuperar-senha", { mensagem: null, erro: null });

    solicitarRedefinicao = async (req, res) => {
        const email = String(req.body?.usuario || "").trim().toLowerCase();
        const emailValido = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
        if (!emailValido || email.length > 150) {
            return res.status(400).render("Login/recuperar-senha", { mensagem: null, erro: "Informe um e-mail válido." });
        }

        const mensagem = "Se houver uma conta ativa com esse e-mail, enviaremos um link para redefinir a senha.";
        try {
            const usuario = await this.loginModel.buscarUsuarioAtivoPorEmail(email);
            if (usuario) {
                const token = crypto.randomBytes(32).toString("base64url");
                const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
                await this.loginModel.criarTokenRedefinicao(usuario.id, tokenHash);

                const base = process.env.APP_BASE_URL ||
                    (process.env.NODE_ENV === "production" ? null : `http://localhost:${process.env.PORT || 3000}`);
                if (!base) throw Object.assign(new Error("APP_BASE_URL não está configurada."), { code: "MAIL_CONFIG_MISSING" });
                const urlBase = new URL(base);
                if (process.env.NODE_ENV === "production" && urlBase.protocol !== "https:") {
                    throw Object.assign(new Error("APP_BASE_URL deve usar HTTPS em produção."), { code: "MAIL_CONFIG_MISSING" });
                }
                const link = new URL("/redefinir-senha", urlBase);
                link.searchParams.set("token", token);
                await this.emailService.enviarLinkRedefinicao(usuario.usuario, link.toString());
            }
        } catch (erro) {
            // A resposta continua genérica para não revelar se o e-mail está cadastrado.
            if (erro.code === "GOOGLE_OAUTH_NOT_CONFIGURED" || erro.code === "MAIL_CONFIG_MISSING") {
                console.warn("Recuperação de senha indisponível: configure o serviço de e-mail e APP_BASE_URL.");
            } else {
                console.error("Erro ao processar recuperação de senha:", erro.code || erro.name || "ERRO");
            }
        }

        return res.render("Login/recuperar-senha", { mensagem, erro: null });
    };

    exibirRedefinicao = async (req, res) => {
        const token = String(req.query?.token || "");
        if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
            return res.status(400).render("Login/redefinir-senha", { token: "", erro: "Este link é inválido ou expirou." });
        }
        try {
            const hash = crypto.createHash("sha256").update(token).digest("hex");
            const valido = await this.loginModel.buscarTokenRedefinicaoValido(hash);
            if (!valido) return res.status(400).render("Login/redefinir-senha", { token: "", erro: "Este link é inválido ou expirou." });
            return res.render("Login/redefinir-senha", { token, erro: null });
        } catch (erro) {
            console.error("Erro ao validar link de redefinição:", erro.code || erro.name || "ERRO");
            return res.status(500).render("Login/redefinir-senha", { token: "", erro: "Não foi possível validar o link agora." });
        }
    };

    redefinirSenha = async (req, res) => {
        const token = String(req.body?.token || "");
        const senha = req.body?.senha;
        const confirmarSenha = req.body?.confirmarSenha;
        if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
            return res.status(400).render("Login/redefinir-senha", { token: "", erro: "Este link é inválido ou expirou." });
        }
        if (typeof senha !== "string" || Buffer.byteLength(senha, "utf8") < 8 || Buffer.byteLength(senha, "utf8") > 72) {
            return res.status(400).render("Login/redefinir-senha", { token, erro: "A senha deve ter entre 8 e 72 bytes." });
        }
        if (senha !== confirmarSenha) {
            return res.status(400).render("Login/redefinir-senha", { token, erro: "As senhas não coincidem." });
        }

        try {
            const hashToken = crypto.createHash("sha256").update(token).digest("hex");
            const senhaHash = await bcrypt.hash(senha, 12);
            const atualizada = await this.loginModel.redefinirSenha(hashToken, senhaHash);
            if (!atualizada) return res.status(400).render("Login/redefinir-senha", { token: "", erro: "Este link é inválido ou expirou." });
            return res.render("Login/senha-redefinida", { erro: null });
        } catch (erro) {
            console.error("Erro ao redefinir senha:", erro.code || erro.name || "ERRO");
            return res.status(500).render("Login/redefinir-senha", { token, erro: "Não foi possível salvar a nova senha." });
        }
    };

    iniciarSessao = (req, usuario) => new Promise((resolve, reject) => {
        req.session.regenerate((erro) => {
            if (erro) return reject(erro);
            req.session.usuario = {
                id: usuario.id,
                nome: usuario.nome,
                perfil: usuario.perfil || "usuario",
                versaoSenha: Number(usuario.versao_sessao || 0),
            };
            req.session.save((erroAoSalvar) => erroAoSalvar ? reject(erroAoSalvar) : resolve());
        });
    });
}

module.exports = LoginController;

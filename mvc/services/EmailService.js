const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

function codificarBase64Mime(texto) {
    const base64 = Buffer.from(texto, "utf8").toString("base64");
    return base64.match(/.{1,76}/g)?.join("\r\n") || "";
}

class EmailService {
    constructor({ fetchImpl = globalThis.fetch } = {}) {
        this.fetch = fetchImpl;
        this.remetente = process.env.MAIL_FROM || process.env.GOOGLE_OAUTH_EMAIL;
    }

    configuracaoOAuth() {
        const { GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REFRESH_TOKEN } = process.env;
        if (!GOOGLE_OAUTH_CLIENT_ID || !GOOGLE_OAUTH_CLIENT_SECRET || !GOOGLE_OAUTH_REFRESH_TOKEN || !this.remetente) {
            const erro = new Error("Configure GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REFRESH_TOKEN e MAIL_FROM no .env.");
            erro.code = "GOOGLE_OAUTH_NOT_CONFIGURED";
            throw erro;
        }
        return { clientId: GOOGLE_OAUTH_CLIENT_ID, clientSecret: GOOGLE_OAUTH_CLIENT_SECRET, refreshToken: GOOGLE_OAUTH_REFRESH_TOKEN };
    }

    async obterAccessToken() {
        const config = this.configuracaoOAuth();
        const resposta = await this.fetch(TOKEN_URL, {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                client_id: config.clientId,
                client_secret: config.clientSecret,
                refresh_token: config.refreshToken,
                grant_type: "refresh_token",
            }),
        });
        const dados = await resposta.json().catch(() => ({}));
        if (!resposta.ok || !dados.access_token) {
            const erro = new Error("O Google não autorizou a renovação do token. Refaça a autorização OAuth.");
            erro.code = resposta.status === 400 || resposta.status === 401 ? "GOOGLE_OAUTH_REAUTH_REQUIRED" : "GOOGLE_OAUTH_TOKEN_ERROR";
            throw erro;
        }
        return dados.access_token;
    }

    criarMensagem(destinatario, url) {
        if (/[\r\n]/.test(destinatario) || !destinatario.includes("@")) {
            throw new TypeError("Endereço de destinatário inválido.");
        }
        const assunto = "Redefinição de senha | Martins Importadora";
        const texto = `Recebemos uma solicitação para redefinir sua senha. Acesse este link, válido por 30 minutos: ${url}\n\nSe você não solicitou, ignore este e-mail.`;
        const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#252525"><div style="background:#252525;padding:24px;color:#fff"><strong style="font-size:20px;letter-spacing:2px">MARTINS</strong><div style="color:#bbb;font-size:11px;letter-spacing:3px">IMPORTADORA</div></div><div style="padding:28px;border:1px solid #eee"><h1 style="font-size:22px">Redefina sua senha</h1><p>Recebemos uma solicitação para alterar a senha da sua conta.</p><p style="margin:28px 0"><a href="${url}" style="background:#F15A24;color:#fff;padding:14px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Criar nova senha</a></p><p style="color:#777;font-size:13px">O link expira em 30 minutos e só pode ser usado uma vez. Se você não solicitou a alteração, ignore este e-mail.</p></div></div>`;
        const remetente = this.remetente.replace(/[\r\n]/g, "");
        const mime = [
            `From: ${remetente}`,
            `To: ${destinatario}`,
            `Subject: =?UTF-8?B?${Buffer.from(assunto, "utf8").toString("base64")}?=`,
            "MIME-Version: 1.0",
            'Content-Type: multipart/alternative; boundary="controle-vendas-email"',
            "",
            "--controle-vendas-email",
            'Content-Type: text/plain; charset="UTF-8"',
            "Content-Transfer-Encoding: base64",
            "",
            codificarBase64Mime(texto),
            "--controle-vendas-email",
            'Content-Type: text/html; charset="UTF-8"',
            "Content-Transfer-Encoding: base64",
            "",
            codificarBase64Mime(html),
            "--controle-vendas-email--",
            "",
        ].join("\r\n");
        return Buffer.from(mime, "utf8").toString("base64url");
    }

    async enviarLinkRedefinicao(destinatario, url) {
        const token = await this.obterAccessToken();
        const resposta = await this.fetch(GMAIL_API, {
            method: "POST",
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body: JSON.stringify({ raw: this.criarMensagem(destinatario, url) }),
        });
        if (!resposta.ok) {
            const erro = new Error("O Gmail não conseguiu enviar a mensagem de recuperação.");
            erro.code = resposta.status === 401 || resposta.status === 403 ? "GOOGLE_GMAIL_PERMISSION_ERROR" : "GOOGLE_GMAIL_SEND_ERROR";
            throw erro;
        }
    }

    async enviarAvisoCadastro(destinatario, nome, email, urlAdmin) {
        if (typeof destinatario !== "string" || !/^[^\s@\r\n]+@[^\s@\r\n]+\.[^\s@\r\n]+$/.test(destinatario)) {
            throw new TypeError("ADMIN_NOTIFICATION_EMAIL inválido.");
        }
        const token = await this.obterAccessToken();
        const escapar = (valor) => String(valor).replace(/[&<>"']/g, (caractere) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[caractere]);
        const assunto = "Nova solicitação de acesso | Martins Importadora";
        const texto = `Uma nova solicitação de acesso foi criada.\nNome: ${nome}\nE-mail: ${email}\n\nEntre no sistema para revisar e decidir: ${urlAdmin}\n\nEste aviso não aprova o cadastro automaticamente.`;
        const html = `<p>Uma nova solicitação de acesso foi criada.</p><p><strong>Nome:</strong> ${escapar(nome)}<br><strong>E-mail:</strong> ${escapar(email)}</p><p><a href="${escapar(urlAdmin)}">Entre no sistema para revisar</a></p><p>Este aviso não aprova o cadastro automaticamente. Faça login como administrador e decida na tela de usuários.</p>`;
        const mime = [
            `From: ${this.remetente.replace(/[\r\n]/g, "")}`, `To: ${destinatario}`,
            `Subject: =?UTF-8?B?${Buffer.from(assunto).toString("base64")}?=`, "MIME-Version: 1.0",
            'Content-Type: multipart/alternative; boundary="controle-vendas-cadastro"', "",
            "--controle-vendas-cadastro", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", codificarBase64Mime(texto),
            "--controle-vendas-cadastro", 'Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", codificarBase64Mime(html),
            "--controle-vendas-cadastro--", "",
        ].join("\r\n");
        const resposta = await this.fetch(GMAIL_API, {
            method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body: JSON.stringify({ raw: Buffer.from(mime, "utf8").toString("base64url") }),
        });
        if (!resposta.ok) {
            const erro = new Error("O Gmail não conseguiu enviar o aviso administrativo.");
            erro.code = resposta.status === 401 || resposta.status === 403 ? "GOOGLE_GMAIL_PERMISSION_ERROR" : "GOOGLE_GMAIL_SEND_ERROR";
            throw erro;
        }
    }

    async verificarConexao() {
        await this.obterAccessToken();
        return true;
    }
}

module.exports = EmailService;

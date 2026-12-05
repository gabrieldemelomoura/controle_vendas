const crypto = require("node:crypto");

const JANELA_FALHAS_MS = 15 * 60 * 1000;
const JANELA_IP_MS = 60 * 1000;
const MAX_ENTRADAS = 10_000;
const COOKIE_DISPOSITIVO = "login_device";
const TEMPO_COOKIE_MS = 180 * 24 * 60 * 60 * 1000;

class LoginProtectionService {
    constructor({ secret = process.env.SESSION_SECRET || "chave-local-apenas-para-desenvolvimento", maxLoginsSimultaneos = 20, agora = Date.now } = {}) {
        this.secret = secret;
        this.maxLoginsSimultaneos = maxLoginsSimultaneos;
        this.agora = agora;
        this.falhasPorConta = new Map();
        this.tentativasPorIp = new Map();
        this.loginsAtivos = 0;
        this.operacoes = 0;
    }

    hashChave(valor) {
        return crypto.createHmac("sha256", this.secret).update(String(valor || "")).digest("hex");
    }

    assinarDispositivo(id) {
        return crypto.createHmac("sha256", this.secret).update(`v1.${id}`).digest("base64url");
    }

    dispositivoConhecido(req) {
        const cookieHeader = String(req.headers?.cookie || "");
        const cookie = cookieHeader.split(";").map((parte) => parte.trim()).find((parte) => parte.startsWith(`${COOKIE_DISPOSITIVO}=`));
        if (!cookie) return false;
        let valor;
        try { valor = decodeURIComponent(cookie.slice(COOKIE_DISPOSITIVO.length + 1)); } catch { return false; }
        const partes = valor.split(".");
        if (partes.length !== 3 || partes[0] !== "v1" || !/^[A-Za-z0-9_-]{32,64}$/.test(partes[1])) return false;
        const esperado = Buffer.from(this.assinarDispositivo(partes[1]));
        const recebido = Buffer.from(partes[2]);
        return esperado.length === recebido.length && crypto.timingSafeEqual(esperado, recebido);
    }

    gravarDispositivoConfiavel(res) {
        if (typeof res.cookie !== "function") return;
        const id = crypto.randomBytes(32).toString("base64url");
        const valor = `v1.${id}.${this.assinarDispositivo(id)}`;
        res.cookie(COOKIE_DISPOSITIVO, valor, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/login",
            maxAge: TEMPO_COOKIE_MS,
        });
    }

    limparMapaExpirado(mapa, agora) {
        for (const [chave, entrada] of mapa) {
            if (entrada.expiraEm <= agora) mapa.delete(chave);
        }
        while (mapa.size > MAX_ENTRADAS) mapa.delete(mapa.keys().next().value);
    }

    avaliar({ req, identifier, honeypot = "" }) {
        const agora = this.agora();
        this.operacoes += 1;
        if (this.operacoes % 128 === 0) {
            this.limparMapaExpirado(this.falhasPorConta, agora);
            this.limparMapaExpirado(this.tentativasPorIp, agora);
        }

        const contaKey = this.hashChave(String(identifier || "").trim().toLowerCase());
        const ipKey = this.hashChave(req.ip || req.socket?.remoteAddress || "ip-desconhecido");
        const falhaAtual = this.falhasPorConta.get(contaKey);
        const falha = falhaAtual?.expiraEm > agora ? falhaAtual : undefined;
        if (!falha && falhaAtual) this.falhasPorConta.delete(contaKey);
        const registroIp = this.tentativasPorIp.get(ipKey);
        const recentes = (registroIp?.tempos || []).filter((tempo) => agora - tempo < JANELA_IP_MS);
        recentes.push(agora);
        this.tentativasPorIp.set(ipKey, { tempos: recentes, expiraEm: agora + JANELA_IP_MS });

        const deviceKnown = this.dispositivoConhecido(req);
        const userAgent = String(req.headers?.["user-agent"] || "");
        const fetchSite = String(req.headers?.["sec-fetch-site"] || "").toLowerCase();
        const userAgentDeNavegador = /(?:Chrome|Chromium|CriOS|Firefox|FxiOS|Safari|Edg|OPR)\//i.test(userAgent);
        const fetchCompatível = ["same-origin", "same-site", "none"].includes(fetchSite);
        const sinalBrowser = userAgentDeNavegador && fetchCompatível;
        const preenchidoHoneypot = String(honeypot || "").trim().length > 0;

        let pontuacao = 0;
        if ((falha?.quantidade || 0) >= 3) pontuacao += 2;
        if (recentes.length >= 8) pontuacao += 3;
        if (!deviceKnown) pontuacao += 1;
        if (!sinalBrowser) pontuacao += 1;
        if (preenchidoHoneypot) pontuacao += 100;

        const risco = preenchidoHoneypot || recentes.length >= 30 || pontuacao >= 5
            ? "alto"
            : pontuacao >= 2 ? "medio" : "baixo";
        return {
            risco,
            falhasRecentes: falha?.quantidade || 0,
            dispositivoConhecido: deviceKnown,
            sinaisCompatíveis: sinalBrowser,
            tentativasIpRecentes: recentes.length,
            chaveConta: contaKey,
        };
    }

    registrarFalha(chaveConta) {
        const agora = this.agora();
        const atual = this.falhasPorConta.get(chaveConta);
        this.falhasPorConta.set(chaveConta, {
            quantidade: atual && atual.expiraEm > agora ? atual.quantidade + 1 : 1,
            expiraEm: agora + JANELA_FALHAS_MS,
        });
        if (this.falhasPorConta.size > MAX_ENTRADAS) this.limparMapaExpirado(this.falhasPorConta, agora);
    }

    registrarSucesso(chaveConta, res) {
        this.falhasPorConta.delete(chaveConta);
        this.gravarDispositivoConfiavel(res);
    }

    adquirirCapacidade() {
        if (this.loginsAtivos >= this.maxLoginsSimultaneos) return false;
        this.loginsAtivos += 1;
        return true;
    }

    liberarCapacidade() {
        this.loginsAtivos = Math.max(0, this.loginsAtivos - 1);
    }
}

module.exports = LoginProtectionService;

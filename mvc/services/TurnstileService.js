const URL_VERIFICACAO = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const SITE_KEY_TESTE = "1x00000000000000000000AA";
const SECRET_KEY_TESTE = "1x0000000000000000000000000000000AA";

class TurnstileService {
    get siteKey() {
        return process.env.TURNSTILE_SITE_KEY || "";
    }

    get disponivel() {
        return Boolean(this.siteKey && process.env.TURNSTILE_SECRET_KEY);
    }

    get usandoChavesDeTeste() {
        return this.siteKey === SITE_KEY_TESTE && process.env.TURNSTILE_SECRET_KEY === SECRET_KEY_TESTE;
    }

    async verificar(token, ip, acaoEsperada = "login") {
        if (!this.disponivel || typeof token !== "string" || token.length < 1 || token.length > 2048) return false;
        // A combinação dummy da Cloudflare é exclusiva para desenvolvimento: sua resposta
        // válida omite action e usa hostname "example.com". Nunca a aceite em produção.
        if (process.env.NODE_ENV === "production" && this.usandoChavesDeTeste) return false;

        const corpo = new URLSearchParams({
            secret: process.env.TURNSTILE_SECRET_KEY,
            response: token,
        });
        if (ip) corpo.set("remoteip", ip);

        try {
            const resposta = await fetch(URL_VERIFICACAO, {
                method: "POST",
                headers: { "content-type": "application/x-www-form-urlencoded" },
                body: corpo,
                signal: AbortSignal.timeout(5000),
            });
            if (!resposta.ok) return false;
            const resultado = await resposta.json();
            if (resultado.success !== true) return false;
            const respostaDaChaveTeste = process.env.NODE_ENV !== "production" && this.usandoChavesDeTeste;
            if (resultado.action !== acaoEsperada && !(respostaDaChaveTeste && !resultado.action)) return false;
            if (process.env.TURNSTILE_EXPECTED_HOSTNAME &&
                resultado.hostname !== process.env.TURNSTILE_EXPECTED_HOSTNAME &&
                !(respostaDaChaveTeste && resultado.hostname === "example.com")) return false;
            return true;
        } catch {
            return false;
        }
    }
}

module.exports = TurnstileService;

const URL_VERIFICACAO = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

class TurnstileService {
    get siteKey() {
        return process.env.TURNSTILE_SITE_KEY || "";
    }

    get disponivel() {
        return Boolean(this.siteKey && process.env.TURNSTILE_SECRET_KEY);
    }

    async verificar(token, ip) {
        if (!this.disponivel || typeof token !== "string" || token.length < 1 || token.length > 2048) return false;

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
            if (resultado.action && resultado.action !== "login") return false;
            if (process.env.TURNSTILE_EXPECTED_HOSTNAME &&
                resultado.hostname !== process.env.TURNSTILE_EXPECTED_HOSTNAME) return false;
            return true;
        } catch {
            return false;
        }
    }
}

module.exports = TurnstileService;

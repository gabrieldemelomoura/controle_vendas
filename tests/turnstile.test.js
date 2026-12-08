const test = require("node:test");
const assert = require("node:assert/strict");
const TurnstileService = require("../mvc/services/TurnstileService");

test("Turnstile valida o token no endpoint oficial, confere ação e hostname", async () => {
    const antigos = {
        site: process.env.TURNSTILE_SITE_KEY,
        secret: process.env.TURNSTILE_SECRET_KEY,
        hostname: process.env.TURNSTILE_EXPECTED_HOSTNAME,
        fetch: global.fetch,
    };
    let chamada;
    process.env.TURNSTILE_SITE_KEY = "site-publico-teste";
    process.env.TURNSTILE_SECRET_KEY = "segredo-servidor-teste";
    process.env.TURNSTILE_EXPECTED_HOSTNAME = "sistema.example.test";
    global.fetch = async (url, options) => {
        chamada = { url, options };
        return { ok: true, json: async () => ({ success: true, action: "login", hostname: "sistema.example.test" }) };
    };
    try {
        assert.equal(new TurnstileService().siteKey, "site-publico-teste");
        assert.equal(await new TurnstileService().verificar("token-falso-fixture", "203.0.113.1"), true);
        assert.equal(chamada.url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
        const corpo = new URLSearchParams(chamada.options.body);
        assert.equal(chamada.options.method, "POST");
        assert.equal(corpo.get("secret"), "segredo-servidor-teste");
        assert.equal(corpo.get("response"), "token-falso-fixture");
        assert.equal(corpo.get("remoteip"), "203.0.113.1");

        global.fetch = async () => ({ ok: true, json: async () => ({ success: true, action: "cadastro", hostname: "sistema.example.test" }) });
        assert.equal(await new TurnstileService().verificar("token", "203.0.113.1"), false);
        global.fetch = async () => ({ ok: true, json: async () => ({ success: true, action: "login", hostname: "host-inesperado.test" }) });
        assert.equal(await new TurnstileService().verificar("token", "203.0.113.1"), false);
    } finally {
        if (antigos.site === undefined) delete process.env.TURNSTILE_SITE_KEY; else process.env.TURNSTILE_SITE_KEY = antigos.site;
        if (antigos.secret === undefined) delete process.env.TURNSTILE_SECRET_KEY; else process.env.TURNSTILE_SECRET_KEY = antigos.secret;
        if (antigos.hostname === undefined) delete process.env.TURNSTILE_EXPECTED_HOSTNAME; else process.env.TURNSTILE_EXPECTED_HOSTNAME = antigos.hostname;
        global.fetch = antigos.fetch;
    }
});

test("Turnstile não aceita token vazio nem funciona sem chaves", async () => {
    const siteAntiga = process.env.TURNSTILE_SITE_KEY;
    const secretAntiga = process.env.TURNSTILE_SECRET_KEY;
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;
    try {
        assert.equal(new TurnstileService().disponivel, false);
        assert.equal(await new TurnstileService().verificar("token", ""), false);
        process.env.TURNSTILE_SITE_KEY = "site";
        process.env.TURNSTILE_SECRET_KEY = "secret";
        assert.equal(await new TurnstileService().verificar("", ""), false);
    } finally {
        if (siteAntiga === undefined) delete process.env.TURNSTILE_SITE_KEY; else process.env.TURNSTILE_SITE_KEY = siteAntiga;
        if (secretAntiga === undefined) delete process.env.TURNSTILE_SECRET_KEY; else process.env.TURNSTILE_SECRET_KEY = secretAntiga;
    }
});

test("chaves oficiais dummy do Turnstile funcionam em desenvolvimento, mas não em produção", async () => {
    const antigos = {
        site: process.env.TURNSTILE_SITE_KEY,
        secret: process.env.TURNSTILE_SECRET_KEY,
        hostname: process.env.TURNSTILE_EXPECTED_HOSTNAME,
        nodeEnv: process.env.NODE_ENV,
        fetch: global.fetch,
    };
    process.env.TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
    process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
    process.env.TURNSTILE_EXPECTED_HOSTNAME = "localhost";
    global.fetch = async () => ({ ok: true, json: async () => ({ success: true, hostname: "example.com" }) });
    try {
        process.env.NODE_ENV = "development";
        assert.equal(await new TurnstileService().verificar("XXXX.DUMMY.TOKEN.XXXX", "127.0.0.1", "cadastro"), true);
        process.env.NODE_ENV = "production";
        assert.equal(await new TurnstileService().verificar("XXXX.DUMMY.TOKEN.XXXX", "127.0.0.1", "cadastro"), false);
    } finally {
        if (antigos.site === undefined) delete process.env.TURNSTILE_SITE_KEY; else process.env.TURNSTILE_SITE_KEY = antigos.site;
        if (antigos.secret === undefined) delete process.env.TURNSTILE_SECRET_KEY; else process.env.TURNSTILE_SECRET_KEY = antigos.secret;
        if (antigos.hostname === undefined) delete process.env.TURNSTILE_EXPECTED_HOSTNAME; else process.env.TURNSTILE_EXPECTED_HOSTNAME = antigos.hostname;
        if (antigos.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = antigos.nodeEnv;
        global.fetch = antigos.fetch;
    }
});

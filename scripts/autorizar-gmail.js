const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const crypto = require("node:crypto");

const raiz = path.join(__dirname, "..");
const arquivoEnv = path.join(raiz, ".env");
if (fs.existsSync(arquivoEnv) && typeof process.loadEnvFile === "function") process.loadEnvFile(arquivoEnv);

function base64url(buffer) {
    return buffer.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function salvarVariavelEnv(nome, valor) {
    const atual = fs.existsSync(arquivoEnv) ? fs.readFileSync(arquivoEnv, "utf8") : "";
    const linha = `${nome}=${valor}`;
    const expressao = new RegExp(`^${nome}=.*$`, "m");
    const atualizado = expressao.test(atual)
        ? atual.replace(expressao, linha)
        : `${atual}${atual && !atual.endsWith("\n") ? "\n" : ""}${linha}\n`;
    fs.writeFileSync(arquivoEnv, atualizado, { mode: 0o600 });
}

async function main() {
    const { GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret, MAIL_FROM: remetente } = process.env;
    if (!clientId || !clientSecret || !remetente) {
        throw new Error("Antes, preencha GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET e MAIL_FROM no .env.");
    }
    const state = base64url(crypto.randomBytes(32));
    const verifier = base64url(crypto.randomBytes(48));
    const challenge = base64url(crypto.createHash("sha256").update(verifier).digest());

    const server = http.createServer(async (req, res) => {
        const callback = new URL(req.url, "http://127.0.0.1");
        if (callback.pathname !== "/oauth2callback") {
            res.writeHead(404).end("Caminho inexistente.");
            return;
        }
        if (callback.searchParams.get("state") !== state) {
            res.writeHead(400).end("A autorização não corresponde a esta solicitação. Feche esta página e tente de novo.");
            server.close();
            return;
        }
        const code = callback.searchParams.get("code");
        if (!code) {
            const erroGoogle = callback.searchParams.get("error");
            const descricaoGoogle = callback.searchParams.get("error_description");
            res.writeHead(400).end("O Google não retornou o código de autorização.");
            if (erroGoogle) console.error(`Autorização recusada pelo Google: ${erroGoogle}${descricaoGoogle ? ` — ${descricaoGoogle}` : ""}`);
            server.close();
            return;
        }
        try {
            const redirectUri = `http://127.0.0.1:${server.address().port}/oauth2callback`;
            const response = await fetch("https://oauth2.googleapis.com/token", {
                method: "POST",
                headers: { "content-type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({
                    code,
                    client_id: clientId,
                    client_secret: clientSecret,
                    redirect_uri: redirectUri,
                    grant_type: "authorization_code",
                    code_verifier: verifier,
                }),
            });
            const tokens = await response.json().catch(() => ({}));
            if (!response.ok) {
                const codigo = typeof tokens.error === "string" ? tokens.error : `HTTP ${response.status}`;
                const descricao = typeof tokens.error_description === "string" ? tokens.error_description : "";
                throw new Error(`A troca do código OAuth falhou (${codigo})${descricao ? `: ${descricao}` : "."}`);
            }
            if (!tokens.refresh_token) {
                throw new Error("O Google autorizou, mas não retornou refresh token. Revogue a autorização antiga da conta Google e execute npm run setup:gmail novamente.");
            }
            salvarVariavelEnv("GOOGLE_OAUTH_REFRESH_TOKEN", tokens.refresh_token);
            res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            res.end("<h2>Conta do Gmail autorizada.</h2><p>O token foi salvo no .env. Você pode fechar esta aba e voltar ao terminal.</p>");
            console.log("Autorização concluída. O refresh token foi salvo no .env (não exibido).");
            server.close();
        } catch (error) {
            res.writeHead(500, { "content-type": "text/plain; charset=utf-8" }).end("Não foi possível concluir a autorização. Confira o terminal.");
            console.error(error.message);
            server.close();
            process.exitCode = 1;
        }
    });

    server.listen(0, "127.0.0.1", () => {
        const redirectUri = `http://127.0.0.1:${server.address().port}/oauth2callback`;
        const params = new URLSearchParams({
            client_id: clientId,
            redirect_uri: redirectUri,
            response_type: "code",
            scope: "https://www.googleapis.com/auth/gmail.send",
            access_type: "offline",
            prompt: "consent",
            state,
            code_challenge: challenge,
            code_challenge_method: "S256",
        });
        console.log("Abra este endereço para autorizar o Gmail remetente:");
        console.log(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
        console.log("A autorização usa um retorno local no seu computador; não torna o app público.");
    });

    const timeout = setTimeout(() => {
        console.error("Tempo esgotado. Rode o comando novamente para tentar outra vez.");
        server.close();
        process.exitCode = 1;
    }, 10 * 60 * 1000);
    timeout.unref();
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});

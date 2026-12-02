const fs = require("node:fs");
const path = require("node:path");
const EmailService = require("../mvc/services/EmailService");

const arquivoEnv = path.join(__dirname, "..", ".env");
if (fs.existsSync(arquivoEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(arquivoEnv);
}

(async () => {
    try {
        await new EmailService().verificarConexao();
        console.log("A conta Gmail OAuth conseguiu obter um token válido. Nenhum e-mail foi enviado.");
    } catch (erro) {
        const codigo = erro.code || erro.name || "ERRO";
        if (codigo === "GOOGLE_OAUTH_NOT_CONFIGURED") {
            console.error("OAuth do Gmail ainda não configurado. Preencha GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET e MAIL_FROM no .env; depois rode npm run setup:gmail.");
        } else if (codigo === "GOOGLE_OAUTH_REAUTH_REQUIRED") {
            console.error("A autorização expirou ou foi revogada. Rode npm run setup:gmail para autorizar novamente.");
        } else {
            console.error(`Não foi possível validar a autorização do Gmail (${codigo}). Confira as credenciais OAuth e tente novamente.`);
        }
        process.exitCode = 1;
    }
})();

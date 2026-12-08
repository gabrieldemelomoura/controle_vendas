function objetoSimples(valor) {
    if (valor === null || typeof valor !== "object" || Array.isArray(valor)) return false;
    const prototipo = Object.getPrototypeOf(valor);
    return prototipo === Object.prototype || prototipo === null;
}

function camposSaoStrings(valor) {
    if (valor === undefined) return true;
    if (!objetoSimples(valor)) return false;
    return Object.values(valor).every((campo) => typeof campo === "string");
}

function validarEntradasEscalares(req, res, next) {
    if (!camposSaoStrings(req.body) || !camposSaoStrings(req.query) || !camposSaoStrings(req.params)) {
        return res.status(400).send("A solicitação contém campos em formato inválido. Envie cada campo como texto simples.");
    }
    return next();
}

module.exports = { validarEntradasEscalares, camposSaoStrings };

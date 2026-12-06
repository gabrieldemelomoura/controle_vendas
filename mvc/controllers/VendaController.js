const VendaModel = require("../model/VendaModel");
const { exigirLogin } = require("../middlewares/Autenticacao");

const STATUS_PERMITIDOS = new Set([
    "aprovada", "aprovado", "paid", "approved", "delivered", "closed",
    "concluida", "finalizada", "cancelada", "cancelled", "pending", "desconhecido",
]);
const MARKETPLACES_PERMITIDOS = new Set(["mercadolivre", "shopee", "amazon"]);

function dataValida(valor) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valor || "")) return false;
    const data = new Date(`${valor}T00:00:00Z`);
    return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === valor;
}

class VendaController {
    constructor(app, vendaModel = new VendaModel()) {
        this.app = app;
        this.vendaModel = vendaModel;
        this.configurarRotas();
    }

    configurarRotas() {
        this.app.get("/venda", exigirLogin, this.listar);
        this.app.get("/venda/:id", exigirLogin, this.detalhar);
    }

    listar = async (req, res) => {
        const busca = String(req.query.busca || "").trim().slice(0, 140);
        const statusEntrada = String(req.query.status || "").trim().toLowerCase();
        const marketplaceEntrada = String(req.query.marketplace || "").trim().toLowerCase();
        const dataInicioEntrada = String(req.query.dataInicio || "").trim();
        const dataFimEntrada = String(req.query.dataFim || "").trim();
        const paginaEntrada = Number.parseInt(req.query.pagina, 10);
        const filtros = {
            busca,
            status: STATUS_PERMITIDOS.has(statusEntrada) ? statusEntrada : "",
            marketplace: MARKETPLACES_PERMITIDOS.has(marketplaceEntrada) ? marketplaceEntrada : "",
            dataInicio: dataValida(dataInicioEntrada) ? dataInicioEntrada : "",
            dataFim: dataValida(dataFimEntrada) ? dataFimEntrada : "",
        };
        const erroFiltro = (dataInicioEntrada && !filtros.dataInicio) || (dataFimEntrada && !filtros.dataFim)
            ? "Informe datas válidas no formato dia/mês/ano."
            : filtros.dataInicio && filtros.dataFim && filtros.dataInicio > filtros.dataFim
                ? "A data inicial não pode ser posterior à data final."
                : null;
        if (erroFiltro) {
            filtros.dataInicio = "";
            filtros.dataFim = "";
        }

        const pagina = Number.isInteger(paginaEntrada) && paginaEntrada > 0 ? Math.min(paginaEntrada, 1000000) : 1;
        const filtrosView = { ...filtros, dataInicio: dataInicioEntrada, dataFim: dataFimEntrada };
        const baseView = {
            usuario: req.session.usuario,
            activePage: "vendas",
            filtros: filtrosView,
            erro: erroFiltro,
            csrfToken: res.locals.csrfToken,
        };
        try {
            let resultado = erroFiltro
                ? { vendas: [], total: 0, faturamento: 0, liquidoMarketplace: 0 }
                : await this.vendaModel.listar({ ...filtros, pagina, limite: 20 });
            const totalPaginas = Math.max(1, Math.ceil(resultado.total / 20));
            const paginaFinal = Math.min(pagina, totalPaginas);
            if (!erroFiltro && resultado.total > 0 && paginaFinal !== pagina) {
                resultado = await this.vendaModel.listar({ ...filtros, pagina: paginaFinal, limite: 20 });
            }
            return res.render("venda/venda", {
                ...baseView,
                ...resultado,
                pagina: paginaFinal,
                totalPaginas,
            });
        } catch (erro) {
            console.error("Erro ao listar vendas:", erro.code || erro.name || "ERRO");
            return res.status(500).render("venda/venda", {
                ...baseView,
                vendas: [], total: 0, faturamento: 0, liquidoMarketplace: 0,
                pagina: 1, totalPaginas: 1,
                erro: "Não foi possível carregar as vendas. Verifique a conexão com o banco de dados.",
            });
        }
    };

    detalhar = async (req, res) => {
        if (!/^\d+$/.test(req.params.id) || Number(req.params.id) < 1) return res.status(404).render("venda/detalhe", {
            venda: null, itens: [], lancamentos: [], usuario: req.session.usuario,
            activePage: "vendas", csrfToken: res.locals.csrfToken,
        });
        try {
            const resultado = await this.vendaModel.buscarPorId(req.params.id);
            if (!resultado) return res.status(404).render("venda/detalhe", {
                venda: null, itens: [], lancamentos: [], usuario: req.session.usuario,
                activePage: "vendas", csrfToken: res.locals.csrfToken,
            });
            return res.render("venda/detalhe", {
                ...resultado, usuario: req.session.usuario, activePage: "vendas",
                csrfToken: res.locals.csrfToken,
            });
        } catch (erro) {
            console.error("Erro ao carregar detalhes da venda:", erro.code || erro.name || "ERRO");
            return res.status(500).render("venda/detalhe", {
                venda: null, itens: [], lancamentos: [], usuario: req.session.usuario,
                activePage: "vendas", csrfToken: res.locals.csrfToken,
                erro: "Não foi possível carregar os detalhes da venda.",
            });
        }
    };
}

module.exports = VendaController;

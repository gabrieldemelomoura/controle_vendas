-- Histórico idempotente de alertas de queda de vendas.
-- Selecione controle_vendas antes de executar esta migration.
CREATE TABLE IF NOT EXISTS alertas_vendas (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    produto_id BIGINT UNSIGNED NOT NULL,
    sku_snapshot VARCHAR(80) NOT NULL,
    nome_snapshot VARCHAR(180) NOT NULL,
    marketplace VARCHAR(30) NOT NULL DEFAULT 'todos',
    dias TINYINT UNSIGNED NOT NULL,
    inicio_periodo_atual DATE NOT NULL,
    fim_periodo_atual DATE NOT NULL,
    inicio_periodo_anterior DATE NOT NULL,
    fim_periodo_anterior DATE NOT NULL,
    unidades_anteriores DECIMAL(12,3) NOT NULL,
    unidades_atuais DECIMAL(12,3) NOT NULL,
    variacao_percentual DECIMAL(8,2) NOT NULL,
    queda_percentual TINYINT UNSIGNED NOT NULL,
    minimo_unidades SMALLINT UNSIGNED NOT NULL,
    status ENUM('novo', 'lido', 'resolvido') NOT NULL DEFAULT 'novo',
    criado_por INT(11) NULL,
    atualizado_por INT(11) NULL,
    identificado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_alerta_produto_periodo (produto_id, marketplace, dias, inicio_periodo_atual),
    KEY idx_alerta_status_data (status, identificado_em),
    KEY idx_alerta_marketplace (marketplace, identificado_em),
    CONSTRAINT fk_alerta_venda_produto FOREIGN KEY (produto_id)
        REFERENCES produtos (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_alerta_venda_criado_por FOREIGN KEY (criado_por)
        REFERENCES usuarios (id) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT fk_alerta_venda_atualizado_por FOREIGN KEY (atualizado_por)
        REFERENCES usuarios (id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

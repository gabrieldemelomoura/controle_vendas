-- Configuração global dos alertas de queda de vendas.
-- Execute com o banco controle_vendas selecionado. Migration aditiva.
CREATE TABLE IF NOT EXISTS configuracoes_alerta_vendas (
    id TINYINT UNSIGNED NOT NULL,
    queda_percentual TINYINT UNSIGNED NOT NULL DEFAULT 30,
    minimo_unidades SMALLINT UNSIGNED NOT NULL DEFAULT 3,
    atualizado_por INT(11) NULL,
    atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    CONSTRAINT fk_config_alerta_usuario FOREIGN KEY (atualizado_por)
        REFERENCES usuarios (id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO configuracoes_alerta_vendas (id, queda_percentual, minimo_unidades)
VALUES (1, 30, 3);

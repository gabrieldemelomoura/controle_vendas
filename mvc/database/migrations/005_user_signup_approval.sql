-- Execute uma única vez no banco controle_vendas.
-- Contas existentes mantêm o acesso atual; novos cadastros ficam pendentes e inativos.
ALTER TABLE usuarios
    ADD COLUMN status_aprovacao ENUM('pendente', 'aprovado', 'rejeitado') NOT NULL DEFAULT 'aprovado';

CREATE INDEX idx_usuarios_status_aprovacao ON usuarios (status_aprovacao, ativo);

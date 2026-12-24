-- Endereço do sinal no módulo, em JSON. NULL nas fontes do simulador, que publicam por conta própria.
ALTER TABLE fontes_sinal ADD COLUMN conexao TEXT;
-- 0: o sinal é lido e pode ser conferido, mas ainda não entra na produção.
ALTER TABLE fontes_sinal ADD COLUMN contando INTEGER NOT NULL DEFAULT 1 CHECK (contando IN (0, 1));
CREATE UNIQUE INDEX idx_fonte_real_por_maquina ON fontes_sinal (maquina_id) WHERE origem = 'real';

-- Comparação entre a contagem do sistema e a contagem manual.
CREATE TABLE conferencias (
  id INTEGER PRIMARY KEY,
  fonte_id INTEGER NOT NULL REFERENCES fontes_sinal (id),
  -- Configuração conferida: mudar a ligação exige conferir de novo.
  conexao TEXT NOT NULL,
  inicio TEXT NOT NULL,
  fim TEXT,
  -- Última leitura considerada, em JSON. Fica gravada para a conferência resistir a uma queda do sistema.
  ultima_leitura TEXT,
  sistema INTEGER NOT NULL DEFAULT 0,
  avisos INTEGER NOT NULL DEFAULT 0,
  manual INTEGER CHECK (manual >= 0),
  responsavel TEXT NOT NULL,
  observacoes TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE UNIQUE INDEX idx_conferencia_aberta ON conferencias (fonte_id) WHERE fim IS NULL;

CREATE TABLE eventos_estado (
  id INTEGER PRIMARY KEY,
  maquina_id INTEGER NOT NULL REFERENCES maquinas (id),
  origem TEXT NOT NULL CHECK (origem IN ('real', 'demo')),
  estado TEXT NOT NULL,
  inicio TEXT NOT NULL,
  -- Último instante em que o estado foi confirmado; NULL em fim indica o estado atual.
  confirmado_ate TEXT NOT NULL,
  fim TEXT
) STRICT;
CREATE INDEX idx_eventos_estado ON eventos_estado (maquina_id, origem, inicio);
CREATE UNIQUE INDEX idx_eventos_estado_aberto ON eventos_estado (maquina_id, origem) WHERE fim IS NULL;

CREATE TABLE motivos_parada (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL UNIQUE,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1))
) STRICT;
INSERT INTO motivos_parada (nome) VALUES ('Manutenção'), ('Falta de matéria-prima'), ('Ajustes de máquina'), ('Limpeza'),
  ('Troca de produto'), ('Falta de operador'), ('Problemas elétricos'), ('Outros');

CREATE TABLE paradas (
  id INTEGER PRIMARY KEY,
  maquina_id INTEGER NOT NULL REFERENCES maquinas (id),
  origem TEXT NOT NULL CHECK (origem IN ('real', 'demo')),
  inicio TEXT NOT NULL,
  confirmada_ate TEXT NOT NULL,
  fim TEXT,
  motivo_id INTEGER REFERENCES motivos_parada (id),
  programada INTEGER NOT NULL DEFAULT 0 CHECK (programada IN (0, 1)),
  observacoes TEXT NOT NULL DEFAULT '',
  responsavel TEXT
) STRICT;
CREATE INDEX idx_paradas ON paradas (maquina_id, origem, inicio);
CREATE UNIQUE INDEX idx_paradas_aberta ON paradas (maquina_id, origem) WHERE fim IS NULL;

-- Turnos e parâmetros nunca são alterados: uma mudança encerra a vigência e cria outro registro.
CREATE TABLE turnos (
  id INTEGER PRIMARY KEY,
  maquina_id INTEGER NOT NULL REFERENCES maquinas (id),
  nome TEXT NOT NULL,
  inicio TEXT NOT NULL,
  fim TEXT NOT NULL,
  dias TEXT NOT NULL,
  pausas TEXT NOT NULL,
  vigente_desde TEXT NOT NULL,
  vigente_ate TEXT
) STRICT;
CREATE INDEX idx_turnos ON turnos (maquina_id, vigente_desde);

CREATE TABLE parametros_producao (
  id INTEGER PRIMARY KEY,
  maquina_id INTEGER NOT NULL REFERENCES maquinas (id),
  ciclo_ideal_segundos REAL CHECK (ciclo_ideal_segundos > 0),
  meta_hora INTEGER CHECK (meta_hora > 0),
  meta_turno INTEGER CHECK (meta_turno > 0),
  meta_dia INTEGER CHECK (meta_dia > 0),
  vigente_desde TEXT NOT NULL,
  vigente_ate TEXT
) STRICT;
CREATE INDEX idx_parametros ON parametros_producao (maquina_id, vigente_desde);

CREATE TABLE refugos (
  id INTEGER PRIMARY KEY,
  maquina_id INTEGER NOT NULL REFERENCES maquinas (id),
  origem TEXT NOT NULL CHECK (origem IN ('real', 'demo')),
  -- Instante dentro do turno ao qual o refugo pertence.
  referencia TEXT NOT NULL,
  quantidade INTEGER NOT NULL CHECK (quantidade >= 0),
  motivo TEXT NOT NULL DEFAULT '',
  responsavel TEXT NOT NULL,
  lancado_em TEXT NOT NULL,
  cancelado_em TEXT,
  cancelado_por TEXT
) STRICT;
CREATE INDEX idx_refugos ON refugos (maquina_id, origem, referencia);

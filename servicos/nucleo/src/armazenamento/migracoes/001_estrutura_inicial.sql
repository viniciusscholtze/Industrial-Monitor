CREATE TABLE maquinas (
  id INTEGER PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL,
  unidade_singular TEXT NOT NULL,
  unidade_plural TEXT NOT NULL,
  monitoramento_ativo INTEGER NOT NULL DEFAULT 1 CHECK (monitoramento_ativo IN (0, 1)),
  ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0, 1)),
  criada_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE eventos_sistema (
  id INTEGER PRIMARY KEY,
  horario TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  nivel TEXT NOT NULL CHECK (nivel IN ('info', 'aviso', 'erro')),
  origem TEXT NOT NULL,
  mensagem TEXT NOT NULL,
  detalhes TEXT
) STRICT;
CREATE INDEX idx_eventos_sistema_horario ON eventos_sistema (horario);

CREATE TABLE auditoria (
  id INTEGER PRIMARY KEY,
  horario TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  usuario TEXT NOT NULL,
  acao TEXT NOT NULL,
  entidade TEXT NOT NULL,
  entidade_id INTEGER,
  valor_anterior TEXT,
  valor_novo TEXT
) STRICT;

INSERT INTO maquinas (codigo, nome, descricao, tipo, unidade_singular, unidade_plural) VALUES
  ('M01', 'Convertedora de papel para sacos', 'Cada pulso representa exatamente um saco.', 'convertedora', 'saco', 'sacos'),
  ('M02', 'Máquina de guardanapos', 'Cada pulso representa exatamente uma folha, não um pacote.', 'guardanapos', 'folha', 'folhas');

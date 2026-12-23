CREATE TABLE configuracoes (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
) STRICT;
INSERT INTO configuracoes VALUES ('simulacao_ativa', '0');

CREATE TABLE fontes_sinal (
  id INTEGER PRIMARY KEY,
  maquina_id INTEGER NOT NULL REFERENCES maquinas (id),
  identificador TEXT NOT NULL UNIQUE,
  origem TEXT NOT NULL CHECK (origem IN ('real', 'demo')),
  protocolo TEXT NOT NULL,
  -- Quantidade de valores do contador antes de voltar a zero (65536 em 16 bits). NULL: desconhecida.
  modulo_contador INTEGER CHECK (modulo_contador > 0),
  zera_ao_reiniciar INTEGER NOT NULL DEFAULT 0 CHECK (zera_ao_reiniciar IN (0, 1)),
  -- Maior velocidade fisicamente possível. NULL: não informada, sem verificação de saltos.
  limite_unidades_minuto INTEGER CHECK (limite_unidades_minuto > 0),
  -- Intervalo sem leituras a partir do qual a produção é marcada como recuperada.
  silencio_segundos INTEGER NOT NULL DEFAULT 30 CHECK (silencio_segundos > 0),
  ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0, 1))
) STRICT;

-- Última leitura aceita: a referência da próxima.
CREATE TABLE estado_fonte (
  fonte_id INTEGER PRIMARY KEY REFERENCES fontes_sinal (id),
  inicializacao TEXT NOT NULL,
  sequencia INTEGER NOT NULL,
  contador INTEGER NOT NULL,
  funcionando INTEGER,
  horario TEXT NOT NULL,
  recebida_em TEXT NOT NULL
) STRICT;

-- Impede que mensagens atrasadas de antes de um reinício sejam contadas de novo.
CREATE TABLE inicializacoes_fonte (
  fonte_id INTEGER NOT NULL REFERENCES fontes_sinal (id),
  inicializacao TEXT NOT NULL,
  unidades INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (fonte_id, inicializacao)
) STRICT, WITHOUT ROWID;

CREATE TABLE contadores (
  maquina_id INTEGER NOT NULL REFERENCES maquinas (id),
  origem TEXT NOT NULL CHECK (origem IN ('real', 'demo')),
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  PRIMARY KEY (maquina_id, origem)
) STRICT, WITHOUT ROWID;

CREATE TABLE leituras (
  id INTEGER PRIMARY KEY,
  fonte_id INTEGER NOT NULL REFERENCES fontes_sinal (id),
  inicializacao TEXT NOT NULL,
  sequencia INTEGER NOT NULL,
  contador INTEGER NOT NULL,
  incremento INTEGER NOT NULL CHECK (incremento >= 0),
  funcionando INTEGER,
  situacao TEXT NOT NULL,
  horario TEXT NOT NULL,
  recebida_em TEXT NOT NULL,
  UNIQUE (fonte_id, inicializacao, sequencia)
) STRICT;
CREATE INDEX idx_leituras_fonte_horario ON leituras (fonte_id, horario);
CREATE INDEX idx_leituras_recebida ON leituras (recebida_em);

CREATE TABLE producao_minuto (
  maquina_id INTEGER NOT NULL REFERENCES maquinas (id),
  origem TEXT NOT NULL CHECK (origem IN ('real', 'demo')),
  minuto TEXT NOT NULL,
  unidades INTEGER NOT NULL,
  recuperadas INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (maquina_id, origem, minuto)
) STRICT, WITHOUT ROWID;

CREATE TABLE fila_influx (
  id INTEGER PRIMARY KEY,
  origem TEXT NOT NULL,
  linha TEXT NOT NULL
) STRICT;

-- 65536 imita um contador de 16 bits. O limite é o do próprio simulador, não uma velocidade da máquina.
INSERT INTO fontes_sinal (maquina_id, identificador, origem, protocolo, modulo_contador, limite_unidades_minuto)
SELECT id, 'sim-' || lower(codigo), 'demo', 'mqtt', 65536, 6000 FROM maquinas WHERE codigo IN ('M01', 'M02');

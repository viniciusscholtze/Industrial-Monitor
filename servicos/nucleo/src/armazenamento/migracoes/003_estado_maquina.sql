ALTER TABLE estado_fonte ADD COLUMN ultimo_pulso_em TEXT;

-- Tempo sem pulsos até a máquina deixar de aparecer como "Produzindo".
-- 60 s é um ponto de partida para testes; o valor de cada máquina deve ser definido na calibração.
ALTER TABLE maquinas ADD COLUMN intervalo_inatividade_segundos INTEGER NOT NULL DEFAULT 60
  CHECK (intervalo_inatividade_segundos > 0);

-- Leva aos painéis a produção por minuto já registrada antes desta versão.
INSERT INTO fila_influx (origem, linha)
SELECT p.origem, 'producao_minuto,maquina=' || m.codigo || ',unidade=' || m.unidade_plural
  || ' unidades=' || p.unidades || 'i,recuperadas=' || p.recuperadas || 'i '
  || (CAST(strftime('%s', p.minuto) AS INTEGER) * 1000)
FROM producao_minuto p JOIN maquinas m ON m.id = p.maquina_id;

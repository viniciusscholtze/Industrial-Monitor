import assert from 'node:assert/strict';
import { test } from 'node:test';
import { converterCsv } from '../src/linhasInflux.js';

async function converter(csv) { const r = []; for await (const l of converterCsv(csv.split('\n'))) r.push(l); return r; }

test('converte tabelas de formatos diferentes, com tipos, etiquetas e horário exatos', async () => {
  assert.deepEqual(await converter(`#datatype,string,long,dateTime:RFC3339,long,string,string,string,string
,result,table,_time,_value,_field,_measurement,unidade,maquina
,_result,0,2026-12-28T04:14:13.915Z,5,incremento,producao,saco,M01

#datatype,string,long,dateTime:RFC3339,double,string,string,string
,result,table,_time,_value,_field,_measurement,maquina
,_result,1,2026-12-28T04:14:13.000000001Z,-1e+12,meta,indicadores,M 02

#datatype,string,long,dateTime:RFC3339,string,string,string
,result,table,_time,_value,_field,_measurement
,_result,2,2026-12-28T04:14:13Z,"a ""b"", c",texto,m`), [
    'producao,maquina=M01,unidade=saco incremento=5i 1798431253915000000',
    'indicadores,maquina=M\\ 02 meta=-1e+12 1798431253000000001',
    'm texto="a \\"b\\", c" 1798431253000000000']);
});

test('erro no meio da consulta não vira uma cópia incompleta', async () => {
  await assert.rejects(converter('#datatype,string,string\n,error,reference\n,memória esgotada,'), /memória esgotada/);
  await assert.rejects(converter('{"code":"x"}'), /inesperada/);
});

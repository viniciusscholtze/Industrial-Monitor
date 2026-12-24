/** Prepara senhas, Mosquitto, Node-RED e InfluxDB. Pode ser executado novamente sem perder dados. */
import bcrypt from 'bcryptjs';
import { createCipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { caminho, config, lerSegredos, salvarSegredos, url } from './lib/ambiente.js';
import { iniciarServico, pararServico, processoDe } from './lib/processos.js';
import { descreverServicos } from './lib/servicos.js';

const aleatorio = () => randomBytes(24).toString('base64url');

const segredos = lerSegredos();
for (const nome of ['chaveInterna', 'mqttNucleo', 'mqttNodeRed', 'mqttSimulador', 'mqttLeitor', 'mqttModulo', 'adminSenha', 'nodeRedSenha', 'nodeRedChave',
  'grafanaSenha', 'grafanaChave', 'influxSenha', 'influxAdmin']) segredos[nome] ??= aleatorio();
segredos.nodeRedHash ??= bcrypt.hashSync(segredos.nodeRedSenha, 10);
salvarSegredos(segredos);

configurarMosquitto();
configurarNodeRed();
await configurarInflux();
console.log('Configuração concluída. As senhas estão em config/segredos.json.');

function configurarMosquitto() {
  mkdirSync(caminho('dados', 'mosquitto'), { recursive: true });
  const linhaSenha = (usuario, senha) => {
    const sal = randomBytes(12);
    const resumo = pbkdf2Sync(senha, sal, 1000, 64, 'sha512');
    return `${usuario}:$7$1000$${sal.toString('base64')}$${resumo.toString('base64')}`;
  };
  const usuarios = { nucleo: segredos.mqttNucleo, nodered: segredos.mqttNodeRed, simulador: segredos.mqttSimulador, leitor: segredos.mqttLeitor, modulo: segredos.mqttModulo };
  writeFileSync(caminho('dados', 'mosquitto', 'senhas.txt'),
    Object.entries(usuarios).map(([usuario, senha]) => `${linhaSenha(usuario, senha)}\n`).join(''));
  writeFileSync(caminho('dados', 'mosquitto', 'mosquitto.conf'), [
    `listener ${config.portas.mosquitto} ${config.endereco}`,
    // Só para módulos MQTT: sem este endereço, nada na rede alcança o Mosquitto.
    ...(config.mosquitto.enderecoNaRede ? [`listener ${config.portas.mosquitto} ${config.mosquitto.enderecoNaRede}`] : []),
    readFileSync(caminho('config', 'mosquitto.conf'), 'utf8').trim(),
    `password_file ${caminho('dados', 'mosquitto', 'senhas.txt')}`,
    `acl_file ${caminho('config', 'mosquitto-permissoes.conf')}`,
    // Em arquivo: no Windows, a saída padrão do Mosquitto fica retida e se perde ao encerrar.
    `log_dest file ${caminho('dados', 'mosquitto', 'mosquitto.log')}`,
    `persistence_location ${caminho('dados', 'mosquitto')}\\`, '',
  ].join('\n'));
}

/** O Node-RED exige credenciais cifradas; aqui ficam só referências às variáveis de ambiente. */
function configurarNodeRed() {
  const credenciais = { 'broker-local': { user: '${IM_MQTT_USUARIO}', password: '${IM_MQTT_SENHA}' } };
  const chave = createHash('sha256').update(segredos.nodeRedChave).digest();
  const iv = randomBytes(16);
  const cifra = createCipheriv('aes-256-ctr', chave, iv);
  const texto = cifra.update(JSON.stringify(credenciais), 'utf8', 'base64') + cifra.final('base64');
  writeFileSync(caminho('aquisicao', 'node-red', 'flows_cred.json'), JSON.stringify({ $: iv.toString('hex') + texto }));
}

async function configurarInflux() {
  mkdirSync(caminho('dados', 'influxdb'), { recursive: true });
  const servico = descreverServicos(segredos).find((s) => s.nome === 'influxdb');
  const jaEstavaAtivo = Boolean(await processoDe(servico));
  await iniciarServico(servico);
  try {
    const { organizacao, repositorios } = config.influxdb;
    if ((await influx('GET', '/api/v2/setup')).allowed) {
      await influx('POST', '/api/v2/setup', {
        username: 'admin', password: segredos.influxSenha, token: segredos.influxAdmin,
        org: organizacao, bucket: repositorios.real, retentionPeriodSeconds: 0,
      });
    }
    const orgID = (await influx('GET', `/api/v2/orgs?org=${organizacao}`)).orgs[0].id;
    const existentes = (await influx('GET', `/api/v2/buckets?orgID=${orgID}&limit=100`)).buckets;
    const ids = [];
    for (const [tipo, name] of Object.entries(repositorios)) {
      const retentionRules = tipo === 'diagnostico' ? [{ type: 'expire', everySeconds: 86400 }] : [];
      const repositorio = existentes.find((b) => b.name === name)
        ?? await influx('POST', '/api/v2/buckets', { orgID, name, retentionRules });
      ids.push(repositorio.id);
    }
    const permitir = (acoes) => ids.flatMap((id) => acoes.map((action) => ({ action, resource: { type: 'buckets', id, orgID } })));
    for (const [nome, acoes] of [['influxLeitura', ['read']], ['influxGravacao', ['read', 'write']]]) {
      if (segredos[nome]) continue;
      segredos[nome] = (await influx('POST', '/api/v2/authorizations',
        { orgID, description: nome, permissions: permitir(acoes) })).token;
      salvarSegredos(segredos);
    }
  } finally {
    if (!jaEstavaAtivo) await pararServico(servico);
  }
}

async function influx(method, rota, corpo) {
  const resposta = await fetch(url('influxdb') + rota, {
    method, body: corpo && JSON.stringify(corpo),
    headers: { authorization: `Token ${segredos.influxAdmin}`, 'content-type': 'application/json' },
  });
  if (!resposta.ok) throw new Error(`InfluxDB ${method} ${rota}: ${resposta.status} ${await resposta.text()}`);
  return resposta.json();
}

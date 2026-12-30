import { join } from 'node:path';
import { caminho, config, url } from './ambiente.js';

const { portas, endereco } = config;

/** Descrição de cada programa, na ordem em que deve iniciar. */
export function descreverServicos(s) {
  const node = caminho('ferramentas', 'node', 'node.exe');
  const mqttUrl = `mqtt://${endereco}:${portas.mosquitto}`;
  return [
    {
      nome: 'mosquitto', porta: portas.mosquitto,
      executavel: join(config.mosquitto.pasta, 'mosquitto.exe'),
      argumentos: ['-c', caminho('dados', 'mosquitto', 'mosquitto.conf')],
    },
    {
      nome: 'influxdb', porta: portas.influxdb, saude: `${url('influxdb')}/api/v2/setup`,
      executavel: caminho('ferramentas', 'influxdb', 'influxd.exe'),
      argumentos: [
        '--http-bind-address', `${endereco}:${portas.influxdb}`,
        '--bolt-path', caminho('dados', 'influxdb', 'influxd.bolt'),
        '--sqlite-path', caminho('dados', 'influxdb', 'influxd.sqlite'),
        '--engine-path', caminho('dados', 'influxdb', 'engine'),
        '--reporting-disabled',
      ],
    },
    {
      nome: 'nucleo', porta: portas.nucleo, saude: `${url('nucleo')}/api/saude`,
      executavel: node, argumentos: [caminho('servicos', 'nucleo', 'src', 'principal.js')],
      ambiente: {
        IM_BANCO: caminho('dados', 'sqlite', 'industrial-monitor.db'),
        IM_COPIAS: caminho('dados', 'copias'), IM_COPIAR: caminho('scripts', 'copiar.js'),
        IM_ENDERECO: endereco, IM_PORTA: String(portas.nucleo), IM_CHAVE_INTERNA: s.chaveInterna,
        IM_ADMIN_SENHA: s.adminSenha,
        IM_MQTT_URL: mqttUrl, IM_MQTT_USUARIO: 'nucleo', IM_MQTT_SENHA: s.mqttNucleo,
        IM_INFLUX_URL: url('influxdb'), IM_INFLUX_ORG: config.influxdb.organizacao, IM_INFLUX_GRAVACAO: s.influxGravacao,
        IM_GRAFANA_URL: url('grafana'),
        ...(config.tvNaRede && { IM_TV_NA_REDE: String(config.tvNaRede), IM_TV_ENDERECO: config.instalacaoDeTeste === true ? endereco : '0.0.0.0' }),
        IM_INFLUX_REAL: config.influxdb.repositorios.real, IM_INFLUX_DEMO: config.influxdb.repositorios.demo,
      },
      encerramento: { endereco: `${url('nucleo')}/interno/encerrar`, chave: s.chaveInterna },
    },
    {
      nome: 'node-red', porta: portas.nodeRed, saude: `${url('nodeRed')}/`,
      executavel: node,
      argumentos: [
        caminho('node_modules', 'node-red', 'red.js'),
        '--userDir', caminho('aquisicao', 'node-red'),
        '--settings', caminho('aquisicao', 'node-red', 'settings.js'),
      ],
      ambiente: {
        IM_ENDERECO: endereco, IM_PORTA: String(portas.nodeRed),
        IM_NODERED_HASH: s.nodeRedHash, IM_NODERED_CHAVE: s.nodeRedChave,
        IM_MQTT_PORTA: String(portas.mosquitto), IM_MQTT_USUARIO: 'nodered', IM_MQTT_SENHA: s.mqttNodeRed,
      },
    },
    {
      nome: 'leitor', porta: portas.leitor, saude: url('leitor'),
      executavel: node, argumentos: [caminho('servicos', 'leitor', 'src', 'principal.js')],
      ambiente: {
        IM_ENDERECO: endereco, IM_PORTA: String(portas.leitor),
        IM_MQTT_URL: mqttUrl, IM_MQTT_USUARIO: 'leitor', IM_MQTT_SENHA: s.mqttLeitor,
        ...(config.instalacaoDeTeste === true && config.portas.placaDeTeste && { IM_PLACA_DE_TESTE: String(config.portas.placaDeTeste) }),
      },
    },
    {
      nome: 'simulador', porta: portas.simulador, saude: url('simulador'),
      executavel: node, argumentos: [caminho('servicos', 'simulador', 'src', 'principal.js')],
      ambiente: {
        IM_ENDERECO: endereco, IM_PORTA: String(portas.simulador),
        IM_MQTT_URL: mqttUrl, IM_MQTT_USUARIO: 'simulador', IM_MQTT_SENHA: s.mqttSimulador,
      },
    },
    {
      nome: 'grafana', pastaProcessos: caminho('ferramentas', 'grafana'), pastaDados: caminho('dados', 'grafana'), porta: portas.grafana, saude: `${url('grafana')}/api/health`,
      executavel: caminho('ferramentas', 'grafana', 'bin', 'grafana.exe'),
      argumentos: ['server', '--homepath', caminho('ferramentas', 'grafana'),
        '--config', caminho('paineis', 'grafana', 'grafana.ini')],
      ambiente: {
        GF_SERVER_HTTP_ADDR: endereco, GF_SERVER_HTTP_PORT: String(portas.grafana),
        GF_PATHS_DATA: caminho('dados', 'grafana'),
        GF_PATHS_LOGS: caminho('dados', 'registros', 'grafana'),
        GF_PATHS_PLUGINS: caminho('dados', 'grafana', 'plugins'),
        GF_PATHS_PROVISIONING: caminho('paineis', 'grafana', 'provisioning'),
        GF_SECURITY_ADMIN_PASSWORD: s.grafanaSenha, GF_SECURITY_SECRET_KEY: s.grafanaChave,
        IM_PAINEIS: caminho('paineis', 'grafana', 'dashboards'),
        GF_DASHBOARDS_DEFAULT_HOME_DASHBOARD_PATH: caminho('paineis', 'grafana', 'dashboards', 'real-geral.json'),
        IM_INFLUX_URL: url('influxdb'), IM_INFLUX_ORG: config.influxdb.organizacao,
        IM_INFLUX_REAL: config.influxdb.repositorios.real, IM_INFLUX_DEMO: config.influxdb.repositorios.demo,
        IM_INFLUX_LEITURA: s.influxLeitura,
      },
    },
    // Por último: começa a vigiar com tudo de pé e é o primeiro a parar. O que ele religou não pode cair junto com ele.
    { nome: 'vigia', executavel: node, argumentos: [caminho('scripts', 'vigiar.js')], pouparFilhos: true },
  ];
}

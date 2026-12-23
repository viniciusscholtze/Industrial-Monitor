import mqtt from 'mqtt';

/** Mantém a conexão com o Mosquitto; reconecta sozinho e avisa só nas mudanças de situação. */
export function conectarMqtt({ url, usuario, senha, aoMudar }) {
  let conectado = false;
  let ultimoErro = null;
  const cliente = mqtt.connect(url, {
    clientId: 'im-nucleo', username: usuario, password: senha, clean: false, reconnectPeriod: 2000,
  });
  const mudar = (novo) => {
    if (novo === conectado) return;
    conectado = novo;
    aoMudar(novo);
  };
  cliente.on('connect', () => { ultimoErro = null; mudar(true); });
  cliente.on('close', () => mudar(false));
  cliente.on('error', (erro) => {
    if (erro.message === ultimoErro) return; // a reconexão repete o mesmo erro a cada 2 s
    ultimoErro = erro.message;
    console.error(`${new Date().toISOString()} MQTT: ${erro.message}`);
  });
  return { conectado: () => conectado, encerrar: () => cliente.endAsync() };
}

import mqtt from 'mqtt';

/** Mantém a conexão com o Mosquitto; reconecta sozinho e avisa só nas mudanças de situação. */
export function conectarMqtt({ url, usuario, senha, assinaturas, aoMudar, aoReceber }) {
  let conectado = false;
  let ultimoErro = null;
  const cliente = mqtt.connect(url, {
    // Sessão persistente: o Mosquitto guarda as leituras enquanto o núcleo estiver parado.
    clientId: 'im-nucleo', username: usuario, password: senha, clean: false, reconnectPeriod: 2000,
  });
  const mudar = (novo) => {
    if (novo === conectado) return;
    conectado = novo;
    aoMudar(novo);
  };
  cliente.on('connect', () => {
    ultimoErro = null;
    cliente.subscribe(assinaturas, { qos: 1 });
    mudar(true);
  });
  cliente.on('close', () => mudar(false));
  cliente.on('error', (erro) => {
    if (erro.message === ultimoErro) return; // a reconexão repete o mesmo erro a cada 2 s
    ultimoErro = erro.message;
    console.error(`${new Date().toISOString()} MQTT: ${erro.message}`);
  });
  // O recebimento só é confirmado depois que aoReceber termina de gravar.
  cliente.on('message', (topico, corpo, pacote) => aoReceber(topico, corpo.toString('utf8'), pacote));
  return {
    conectado: () => conectado,
    publicar: (topico, conteudo, opcoes) => cliente.publish(topico, JSON.stringify(conteudo), { qos: 1, ...opcoes }),
    encerrar: () => cliente.endAsync(),
  };
}

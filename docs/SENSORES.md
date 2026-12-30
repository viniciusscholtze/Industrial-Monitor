# Sensores: compra, ligação e conferência

O sistema só lê sinais. Ele não envia comandos ao módulo nem à máquina, e nada deve ser ligado em série com os circuitos dela. **A instalação elétrica deve ser feita por um eletricista, com a máquina desligada e bloqueada.**

```text
sensor → módulo contador → rede → leitor → Mosquitto → Node-RED → contagem
```

**Vai usar Arduino?** Siga [Arduino por USB](ARDUINO.md) para as peças e a ligação, e volte aqui para a conferência (item 3). Os itens 1 e 2 tratam de módulos industriais.

## 1. Antes de comprar

Levante em cada máquina:

| Informação | Para que serve |
|---|---|
| Velocidade máxima, em unidades por minuto | Escolher a velocidade de resposta do sensor e do módulo |
| Ponto que se move **uma vez por unidade** | Um pulso precisa ser exatamente um saco ou uma folha |
| Material e distância desse ponto | Escolher o tipo de sensor |
| Tensão disponível no painel, medida pelo eletricista | Alimentar o sensor e o módulo |
| Distância até o computador e rede no local | Definir o cabo |
| Poeira de papel, vibração, espaço | Escolher a proteção e a fixação |

O módulo precisa ter:

- **contador próprio** nas entradas. Um módulo que só informa ligado ou desligado perde pulsos entre duas leituras;
- contador de **32 bits** e que **não se apague** ao faltar energia. Sem isso, perde-se o que foi produzido entre a última leitura e a queda;
- entrada compatível com a saída do sensor (PNP ou NPN) e isolada;
- frequência de contagem acima da velocidade máxima da máquina, com folga;
- Modbus TCP por cabo de rede ou MQTT com contador acumulado.

Se possível, um segundo sinal para "máquina ligada", por exemplo um sensor de corrente com saída de contato. Sem ele, o painel não distingue máquina desligada de máquina ligada sem produzir.

Não compre antes de conferir o manual do módulo com esta lista.

## 2. Ligar

1. Dê ao módulo um endereço fixo na rede, como 192.168.0.50.
2. Abra http://127.0.0.1:8080/sensores e entre com a senha `adminSenha`.
3. Preencha a **Ligação** com os dados do manual e salve.
4. Em poucos segundos, deve aparecer "Recebendo sinal" e o contador do módulo.

| Mensagem | O que verificar |
|---|---|
| "sem conexão com o módulo" ou "não respondeu" | Cabo, alimentação, endereço e porta |
| "registrador inexistente" | Alguns manuais numeram a partir de 1 ou de 30001/40001. Aqui a numeração começa em 0 |
| "função não aceita" | Troque entre registrador de entrada e de retenção |
| Contador com valor absurdo ou que salta | Troque a ordem das partes no formato de 32 bits |

Nesta fase, o sinal está **só em teste** e não entra na produção.

## 3. Conferir com a contagem manual

Comece pela M01. Para cada ensaio: máquina parada, **Iniciar conferência**, produzir contando à mão, parar a máquina e **Concluir**.

| Ensaio | Quantidade sugerida |
|---|---|
| Velocidade baixa | 500 unidades |
| Velocidade normal | 500 unidades |
| Velocidade máxima | 500 unidades |
| Computador desligado no meio do ensaio e ligado de novo | 500 unidades |
| Ligar e parar a máquina várias vezes | 10 partidas |

O resultado esperado é "Exata" em todos.

| Diferença | Causa provável |
|---|---|
| Sistema com o dobro | O sensor vê duas partes por unidade, como os dois lados de um ressalto |
| Sistema um pouco maior | Vibração com a máquina parada perto do sensor, ou contato que trepida |
| Sistema menor, só em alta velocidade | Sensor ou entrada lentos demais |
| Sistema menor no ensaio do computador desligado | O módulo perde a contagem ou conta pouco antes de voltar a zero |

Corrija a causa no sensor. O sistema não aplica fator de correção, porque isso esconderia o erro.

## 4. Começar a contar

Com uma conferência exata, clique em **Começar a contar a produção**. Conta só o que vier depois.

Mudar a ligação desliga a contagem, porque outro módulo tem outro contador. Trocar um módulo sem mudar a ligação exige desligar e ligar a contagem.

Acerte também, em **Configuração**, o tempo sem pulsos que caracteriza parada: ele deve ser maior que o maior intervalo normal entre duas unidades.

## Módulos MQTT

O Mosquitto só atende este computador. Para um módulo da rede enviar dados:

1. Em `config/padrao.json`, preencha `enderecoNaRede` com o endereço fixo deste computador, como `"192.168.0.10"`.
2. Execute `Parar.cmd`, `Configurar.cmd` e `Iniciar.cmd`.
3. Libere no Firewall do Windows a porta 1883, somente para o endereço do módulo.
4. No módulo, use o usuário `modulo`, a senha `mqttModulo` de `config/segredos.json` e um tópico que comece com `im/modulos/`.

O módulo deve enviar o contador acumulado periodicamente, mesmo com a máquina parada; caso contrário, aparecerá "Sem comunicação". A senha trafega sem criptografia: use uma rede separada da rede de visitantes.

## Teste sem equipamento

`scripts/testar-sensor.js` usa um módulo Modbus simulado e provoca seis falhas. Como grava produção real, ele só roda numa cópia do projeto, configurada com outras portas e `"instalacaoDeTeste": true` em `config/padrao.json`. Com o argumento `vigia`, ele também comprova que o sistema religa sozinho os programas derrubados.

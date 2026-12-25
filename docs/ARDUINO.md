# Arduino por USB

Opção mais simples e barata para ler as máquinas. A placa conta os pulsos e envia o total ao computador; ela não recebe comandos e não tem saída para a máquina.

```text
máquina ──(cabo do sensor, 10 m)── módulo optoacoplador ── Arduino ──(cabo USB curto)── notebook
```

**Deixe o Arduino ao lado do notebook.** Um cabo USB comum funciona até cerca de 5 metros; o fio do sensor vai mais longe. Uma placa atende duas máquinas.

**A instalação na máquina deve ser feita por um eletricista, com ela desligada e bloqueada. Não ligue nada aos circuitos dela.**

## 1. Peças

| Peça | Quantidade para uma máquina | Observação |
|---|---|---|
| Placa Leonardo R3 com cabo USB | 1 (serve para duas máquinas) | A Uno e a Nano funcionam, com a limitação descrita no item 6 |
| Fonte 9 V 1 A, plugue P4, positivo no centro | 1 (serve para duas) | **Obrigatória:** só com a USB, o sensor não recebe tensão suficiente |
| Sensor indutivo LJ12A3-4-Z/**BY** (PNP) | 1 | Detecta metal a 2 ou 3 mm. O final BX (NPN) não serve nesta ligação |
| Módulo optoacoplador PC817 de 2 canais, entrada de 3,6 a 24 V | 1 (serve para duas) | Protege a placa |
| Cabo **blindado** de 3 ou 4 vias, 0,22 mm² ou mais | A distância, com folga | Para 10 m, compre 12 a 15 m |
| Caixa plástica, suporte firme do sensor, fios curtos | 1 | |

Para enxergar papel no lugar de metal, use um sensor fotoelétrico **PNP que aceite de 8 a 24 V**. O E18-D80NK, de 5 V, só é indicado para teste na mesa: a 10 metros, o sinal fraco fica mais sujeito a ruído.

## 2. Ligar os fios

Faça primeiro **na mesa**, com tudo desligado. Confira as cores na etiqueta do sensor e os nomes no módulo, que podem mudar conforme o fabricante.

| De | Para |
|---|---|
| Fonte 9 V | Conector redondo do Arduino |
| Sensor, fio marrom (+) | Arduino, **VIN** |
| Sensor, fio azul (−) | Arduino, **GND** |
| Sensor, fio preto (sinal) | Módulo, **entrada 1** (IN1) |
| Módulo, GND da entrada | Arduino, **GND** |
| Módulo, **saída 1** (V1) | Arduino, **pino 2** |
| Módulo, GND da saída | Arduino, **GND** |
| Malha do cabo blindado | Arduino, **GND**, só nesta ponta |

Segunda máquina: marrom em VIN, azul em GND, preto na entrada 2 e saída 2 no **pino 3**.

**Nunca ligue o fio preto do sensor direto no pino do Arduino.** O sinal passa de 5 V e queima a placa.

## 3. Gravar o programa

É feito uma vez e precisa de internet só para baixar o Arduino IDE.

1. Instale o Arduino IDE de https://www.arduino.cc/en/software.
2. Abra `aquisicao/arduino/contador/contador.ino`.
3. Ligue a placa pela USB. Em **Ferramentas > Placa**, escolha **Arduino Leonardo**; em **Porta**, a que tiver o nome da placa.
4. Clique em **Carregar** e espere terminar.
5. **Feche o Arduino IDE.** Com ele aberto, o sistema pode não conseguir usar a porta.

Teste: aproxime um metal do sensor. A luz do sensor e a luz **L** da placa devem acender juntas. Se a luz L fizer o contrário, troque a posição do jumper do módulo.

## 4. Cadastrar no sistema

1. Abra http://127.0.0.1:8080/sensores e entre com a senha `adminSenha`.
2. Escolha a máquina e, em **Comunicação**, **Arduino por USB**.
3. Em **Placa**, deixe **Encontrar a placa sozinho**. Assim, ela pode ser ligada em qualquer entrada USB.
4. Escolha a entrada: **1** para o pino 2, **2** para o pino 3.
5. Informe a velocidade máxima da máquina e salve.

Passe o metal na frente do sensor algumas vezes: o contador deve subir um a cada passagem. O sinal fica **só em teste** até você fazer a [conferência manual](SENSORES.md#3-conferir-com-a-contagem-manual) e mandar contar.

| Mensagem | O que fazer |
|---|---|
| "nenhuma placa ligada por USB" | Verifique o cabo. Alguns cabos só carregam e não passam dados |
| "nenhuma placa Arduino identificada" | Placa Uno ou Nano compatível: escolha a porta na lista |
| "a porta está em uso por outro programa" | Feche o Arduino IDE |
| "não está enviando a contagem" | Grave o programa do item 3 |
| Contador parado, com sinal | A luz do sensor acende? Se não, confira a fonte de 9 V e a distância do metal |

## 5. Instalar na máquina

- Fixe o sensor num suporte firme, onde uma peça de metal passe **uma vez por saco ou folha**, a 2 ou 3 mm, sem encostar.
- Não passe o cabo do sensor junto com cabos de motor ou inversor. Se precisar cruzar, cruze em ângulo reto.
- Coloque a placa e o módulo numa caixa fechada, longe do pó.
- Desative a suspensão do notebook na tomada, inclusive com a tampa fechada.

## 6. O que esperar da contagem

| Situação | Resultado |
|---|---|
| Notebook desligado ou cabo USB solto, com a fonte de 9 V ligada | A placa segue contando e o sistema recupera tudo depois |
| Falta de energia na placa com o sistema lendo | Perde no máximo os pulsos dos últimos 2 segundos, aproximadamente |
| Falta de energia na placa com o notebook desligado | Perde o que foi contado desde que ele foi desligado |
| Placa Uno ou Nano | Reinicia quando o sistema abre a porta e perde o que contou com o notebook desligado. Prefira a Leonardo |
| Ruído elétrico de menos de 0,4 ms | Ignorado |
| Peça parada tremendo na borda do sensor | Pode contar a mais: ajuste a posição do sensor |

O programa acompanha até 500 pulsos por segundo, o mesmo limite informado para o sensor.

Ao trocar a placa por outra, desligue e ligue de novo a contagem na tela.

## Teste sem equipamento

Na instalação de teste descrita em [SENSORES.md](SENSORES.md#teste-sem-equipamento), acrescente `"placaDeTeste": 21899` às portas de `config/padrao.json` e execute `scripts/testar-sensor.js usb`.

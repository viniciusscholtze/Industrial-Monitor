/*
 * Industrial Monitor: contador de pulsos por USB.
 * Placas: Leonardo (recomendada), Uno ou Nano, todas de 5 V e 16 MHz.
 *
 * Ligação: sinal da máquina 1 no pino 2, sinal da máquina 2 no pino 3. O pulso leva o pino ao GND.
 * Veja docs/ARDUINO.md. Não ligue sensor de 9, 12 ou 24 V direto no pino.
 *
 * A placa só conta e informa. Ela não recebe comandos e não tem saída para a máquina.
 */
#include <EEPROM.h>

const uint8_t ENTRADAS = 2;
const uint8_t PINOS[ENTRADAS] = {2, 3};
// O sinal é lido a cada 0,2 ms e só muda depois de 3 leituras iguais: ruído mais curto que 0,4 ms não conta.
const uint8_t LEITURAS_IGUAIS = 3;
const unsigned long INTERVALO_ENVIO_MS = 500;

#if F_CPU != 16000000L || !defined(TIMSK1)
#error "Use uma placa Leonardo, Uno ou Nano de 16 MHz."
#endif

struct Identidade {
  uint16_t marca;
  uint32_t placa;    // sorteada na primeira vez que a placa liga
  uint32_t partida;  // quantas vezes a placa já ligou
};
const uint16_t MARCA = 0x494D;

volatile uint32_t contadores[ENTRADAS];
volatile bool ativas[ENTRADAS];
uint8_t diferentes[ENTRADAS];
Identidade identidade;
uint32_t sequencia = 0;
unsigned long ultimoEnvio = 0;

// Roda por interrupção: a contagem não espera o envio pela USB.
ISR(TIMER1_COMPA_vect) {
  for (uint8_t i = 0; i < ENTRADAS; i++) {
    const bool ativa = digitalRead(PINOS[i]) == LOW;
    if (ativa == ativas[i]) { diferentes[i] = 0; continue; }
    if (++diferentes[i] < LEITURAS_IGUAIS) continue;
    diferentes[i] = 0;
    ativas[i] = ativa;
    if (ativa) contadores[i]++;
  }
}

uint32_t sortear() {
  uint32_t valor = 2166136261UL;
  for (uint8_t i = 0; i < 64; i++) {
    valor = (valor ^ analogRead(A0 + i % 4) ^ micros()) * 16777619UL;
    delay(1);
  }
  return valor;
}

uint16_t verificacao(const char *texto) {  // CRC-16/CCITT-FALSE
  uint16_t crc = 0xFFFF;
  while (*texto) {
    crc ^= (uint16_t)(uint8_t)*texto++ << 8;
    for (uint8_t i = 0; i < 8; i++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
  }
  return crc;
}

void enviar() {
  uint32_t copia[ENTRADAS];
  noInterrupts();
  for (uint8_t i = 0; i < ENTRADAS; i++) copia[i] = contadores[i];
  interrupts();
  char linha[72];
  snprintf(linha, sizeof(linha), "IM1;%08lX;%lu;%lu;%lu;%lu", (unsigned long)identidade.placa, (unsigned long)identidade.partida,
           (unsigned long)sequencia, (unsigned long)copia[0], (unsigned long)copia[1]);
  char fim[8];
  snprintf(fim, sizeof(fim), ";%04X", verificacao(linha));
  Serial.print(linha);
  Serial.println(fim);
  sequencia++;
}

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  for (uint8_t i = 0; i < ENTRADAS; i++) pinMode(PINOS[i], INPUT_PULLUP);

  EEPROM.get(0, identidade);
  if (identidade.marca != MARCA) identidade = {MARCA, sortear(), 0};
  identidade.partida++;
  EEPROM.put(0, identidade);

  Serial.begin(115200);
  delay(50);
  // Uma peça já parada na frente do sensor não é um pulso novo.
  for (uint8_t i = 0; i < ENTRADAS; i++) ativas[i] = digitalRead(PINOS[i]) == LOW;

  // Temporizador 1: 16 MHz / 8 / 400 = 5000 leituras por segundo.
  noInterrupts();
  TCCR1A = 0;
  TCCR1B = _BV(WGM12) | _BV(CS11);
  TCNT1 = 0;
  OCR1A = 399;
  TIMSK1 = _BV(OCIE1A);
  interrupts();
}

void loop() {
  digitalWrite(LED_BUILTIN, ativas[0] || ativas[1]);  // para conferir o sensor na bancada
  if (millis() - ultimoEnvio >= INTERVALO_ENVIO_MS) {
    ultimoEnvio = millis();
    enviar();
  }
}

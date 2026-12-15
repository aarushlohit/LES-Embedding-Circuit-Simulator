// LES ESP32 peripheral probe. Each block prints LES:<key>=<value>. Created by AarushLohit.
// Pins follow Exp 1 where relevant: ADC GPIO34, PWM GPIO25.
volatile uint32_t ticks = 0;
hw_timer_t *tmr = nullptr;
void IRAM_ATTR onTimer() { ticks++; }

void setup() {
  Serial.begin(115200);
  delay(50);
  Serial.println("LES:boot=1");
  // GPIO: outputs, read back via GPIO_OUT register
  pinMode(2, OUTPUT); pinMode(4, OUTPUT); pinMode(18, OUTPUT);
  digitalWrite(2, HIGH); digitalWrite(4, LOW); digitalWrite(18, HIGH);
  Serial.printf("LES:gpio_out=0x%08x\n", (unsigned)REG_READ(GPIO_OUT_REG));
  // Timers: esp_timer and a hardware timer ISR over a 1 s busy window
  tmr = timerBegin(1000000);           // 1 MHz tick
  timerAttachInterrupt(tmr, &onTimer);
  timerAlarm(tmr, 1000, true, 0);       // every 1 ms
  int64_t t0 = esp_timer_get_time(); uint32_t m0 = millis();
  delay(1000);
  int64_t t1 = esp_timer_get_time(); uint32_t m1 = millis();
  Serial.printf("LES:esp_timer_us=%lld\nLES:millis=%u\nLES:timer_isr=%u\n", (long long)(t1 - t0), (unsigned)(m1 - m0), (unsigned)ticks);
#ifndef LES_SKIP_ADC
  // ADC: GPIO34 (ADC1_CH6). Observed: hangs under Espressif QEMU (see capability matrix).
  Serial.printf("LES:adc34_raw=%d\n", analogRead(34));
  Serial.printf("LES:adc34_mv=%d\n", analogReadMilliVolts(34));
#else
  Serial.println("LES:adc34_raw=skipped");
#endif
  // PWM (LEDC): Exp 1 fixed duty 191/255 on GPIO25
  bool ok = ledcAttach(25, 5000, 8);
  ledcWrite(25, 191);
  Serial.printf("LES:ledc_attach=%d\nLES:ledc_read=%u\n", ok ? 1 : 0, (unsigned)ledcRead(25));
  Serial.printf("LES:gpio_out_w1ts_path=0x%08x\n", (unsigned)REG_READ(GPIO_OUT_REG));
  Serial.printf("LES:gpio_enable=0x%08x\n", (unsigned)REG_READ(GPIO_ENABLE_REG));
  Serial.println("LES:done=1");
}
void loop() { delay(1000); }

// LES reference firmware: Arduino UNO (ATmega328P) blink on D13 = PB5.
#include <avr/io.h>
#include <util/delay.h>
int main(void) {
  DDRB |= (1 << DDB5);
  for (;;) { PORTB ^= (1 << PORTB5); _delay_ms(500); }
}

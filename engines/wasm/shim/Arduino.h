// LES Arduino-ESP32 compatibility layer for the WebAssembly execution mode. Created by AarushLohit.
//
// Student code is compiled by a real C++ compiler (clang, wasm32, libc++) against THIS header. Every hardware access goes through an
// import from the module "les" implemented by the simulator host; nothing here touches a real machine. It is a compatibility layer:
// APIs that are not declared here produce a normal "was not declared" compile error on the student's line, which is how unsupported
// hardware is reported. Time is virtual: delay()/delayMicroseconds() suspend the program and advance the simulation clock.
// Documented API list: docs/validation/wasm-api.md
#pragma once
#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <math.h>
#include <string>
#include <algorithm>
#include <functional>

#define LES_IMPORT(n) __attribute__((import_module("les"), import_name(#n)))
extern "C" {
LES_IMPORT(pin_mode) void les_pin_mode(int pin, int mode);
LES_IMPORT(digital_write) void les_digital_write(int pin, int v);
LES_IMPORT(digital_read) int les_digital_read(int pin);
LES_IMPORT(analog_read) int les_analog_read(int pin);
LES_IMPORT(analog_write) void les_analog_write(int pin, int v255);
LES_IMPORT(tone) void les_tone(int pin, unsigned hz);
LES_IMPORT(no_tone) void les_no_tone(int pin);
LES_IMPORT(servo) void les_servo(int pin, int angle);
LES_IMPORT(millis) unsigned les_millis(void);
LES_IMPORT(micros) unsigned les_micros(void);
LES_IMPORT(delay_us) void les_delay_us(unsigned us);
LES_IMPORT(serial_write) void les_serial_write(int port, const char* p, int n);
LES_IMPORT(serial_available) int les_serial_available(int port);
LES_IMPORT(serial_read) int les_serial_read(int port, int consume);
LES_IMPORT(attach_isr) void les_attach_isr(int pin, int idx, int mode);
LES_IMPORT(detach_isr) void les_detach_isr(int pin);
LES_IMPORT(timer_set) void les_timer_set(int idx, double periodUs, int reload, int on);
LES_IMPORT(i2c_begin) void les_i2c_begin(int bus, int sda, int scl, int slaveAddr);
LES_IMPORT(i2c_write) int les_i2c_write(int bus, int addr, const uint8_t* p, int n);
LES_IMPORT(i2c_read) int les_i2c_read(int bus, int addr, uint8_t* p, int n);
LES_IMPORT(lcd) void les_lcd(int rs, int en, int d4, int d5, int d6, int d7, int op, int a, int b);
LES_IMPORT(nvm_set) void les_nvm_set(const char* key, const uint8_t* p, int n);
LES_IMPORT(nvm_get) int les_nvm_get(const char* key, uint8_t* p, int cap);
LES_IMPORT(nvm_del) void les_nvm_del(const char* key);
LES_IMPORT(nvm_clear) void les_nvm_clear(const char* prefix);
LES_IMPORT(spi_transfer) int les_spi_transfer(int v);
LES_IMPORT(adc_resolution) void les_adc_resolution(int bits);
struct les_arg { double d; uint32_t s; uint32_t t; };  // t: 0 number, 1 C string (s = pointer)
LES_IMPORT(lib) double les_lib(int obj, const char* kind, const char* method, const les_arg* a, int n);
LES_IMPORT(lib_str) int les_lib_str(int obj, const char* kind, const char* method, const les_arg* a, int n, char* out, int cap);
}

// ---------------------------------------------------------------- constants and macros
typedef bool boolean; typedef uint8_t byte; typedef uint16_t word;
#define HIGH 0x1
#define LOW 0x0
#define INPUT 0x01
#define OUTPUT 0x03
#define INPUT_PULLUP 0x05
#define INPUT_PULLDOWN 0x09
#define PULLUP 0x04
#define RISING 0x01
#define FALLING 0x02
#define CHANGE 0x03
#define ONLOW 0x04
#define ONHIGH 0x05
#define LSBFIRST 0
#define MSBFIRST 1
#define DEC 10
#define HEX 16
#define OCT 8
#define BIN 2
#define PI 3.1415926535897932384626433832795
#define HALF_PI 1.5707963267948966192313216916398
#define TWO_PI 6.283185307179586476925286766559
#define DEG_TO_RAD 0.017453292519943295769236907684886
#define RAD_TO_DEG 57.295779513082320876798154814105
#define EULER 2.718281828459045235360287471352
class __FlashStringHelper;  // Arduino's marker type for strings in flash (here: ordinary memory)
#define FPSTR(p) (reinterpret_cast<const __FlashStringHelper*>(p))
#define PROGMEM
#define PSTR(x) (x)
#define F(x) FPSTR(PSTR(x))
typedef const char* PGM_P; typedef const void* PGM_VOID_P;
#define pgm_read_byte(a) (*(const uint8_t*)(a))
#define pgm_read_word(a) (*(const uint16_t*)(a))
#define pgm_read_dword(a) (*(const uint32_t*)(a))
#define pgm_read_float(a) (*(const float*)(a))
#define pgm_read_ptr(a) (*(void* const*)(a))
#define pgm_read_byte_near pgm_read_byte
#define pgm_read_word_near pgm_read_word
#define pgm_read_dword_near pgm_read_dword
#define strlen_P strlen
#define strcmp_P strcmp
#define strncmp_P strncmp
#define strcpy_P strcpy
#define strncpy_P strncpy
#define strcat_P strcat
#define memcpy_P memcpy
#define memcmp_P memcmp
#define sprintf_P sprintf
#define snprintf_P snprintf
#define vsnprintf_P vsnprintf
#define IRAM_ATTR
#define DRAM_ATTR
#define RTC_DATA_ATTR
#define ICACHE_RAM_ATTR
#define NOINLINE_ATTR
#define bit(b) (1UL << (b))
#define bitRead(v, b) (((v) >> (b)) & 0x01)
#define bitSet(v, b) ((v) |= (1UL << (b)))
#define bitClear(v, b) ((v) &= ~(1UL << (b)))
#define bitWrite(v, b, x) ((x) ? bitSet(v, b) : bitClear(v, b))
#define lowByte(w) ((uint8_t)((w) & 0xff))
#define highByte(w) ((uint8_t)((w) >> 8))
#define radians(d) ((d) * DEG_TO_RAD)
#define degrees(r) ((r) * RAD_TO_DEG)
#define sq(x) ((x) * (x))
#define clockCyclesPerMicrosecond() 240L
#define digitalPinToInterrupt(p) (p)
#define NUM_DIGITAL_PINS 40
#define LED_BUILTIN 2
#define portTICK_PERIOD_MS 1
#define pdMS_TO_TICKS(ms) (ms)
#define ARDUINO 10815
#define ESP32 1
#define ARDUINO_ARCH_ESP32 1
#define LES_WASM_MODE 1

static const uint8_t TX = 1, RX = 3, SDA = 21, SCL = 22, SS = 5, MOSI = 23, MISO = 19, SCK = 18;
static const uint8_t A0 = 36, A3 = 39, A4 = 32, A5 = 33, A6 = 34, A7 = 35, A10 = 4, A11 = 0, A12 = 2, A13 = 15, A14 = 13, A15 = 12, A16 = 14, A17 = 27, A18 = 25, A19 = 26;
static const uint8_t T0 = 4, T1 = 0, T2 = 2, T3 = 15, T4 = 13, T5 = 12, T6 = 14, T7 = 27, T8 = 33, T9 = 32, DAC1 = 25, DAC2 = 26;

#ifndef min
#define min(a, b) ((a) < (b) ? (a) : (b))
#define max(a, b) ((a) > (b) ? (a) : (b))
#endif
#ifndef abs
#define abs(x) ((x) > 0 ? (x) : -(x))
#endif
#define constrain(amt, low, high) ((amt) < (low) ? (low) : ((amt) > (high) ? (high) : (amt)))
#define round(x) ((x) >= 0 ? (long)((x) + 0.5) : (long)((x) - 0.5))
static inline long map(long x, long in_min, long in_max, long out_min, long out_max) { return (x - in_min) * (out_max - out_min) / (in_max - in_min) + out_min; }

// ---------------------------------------------------------------- time and GPIO
static inline unsigned long millis() { return les_millis(); }
static inline unsigned long micros() { return les_micros(); }
static inline void delay(unsigned long ms) { while (ms > 4000000UL) { les_delay_us(4000000000U); ms -= 4000000UL; } les_delay_us((unsigned)(ms * 1000UL)); }
static inline void delayMicroseconds(unsigned us) { les_delay_us(us); }
static inline void yield() { les_delay_us(0); }
static inline void pinMode(uint8_t pin, uint8_t mode) { les_pin_mode(pin, mode); }
static inline void digitalWrite(uint8_t pin, uint8_t v) { les_digital_write(pin, v ? 1 : 0); }
static inline int digitalRead(uint8_t pin) { return les_digital_read(pin); }
static inline int analogRead(uint8_t pin) { return les_analog_read(pin); }
static inline void analogReadResolution(uint8_t bits) { les_adc_resolution(bits); }
static inline void analogSetAttenuation(int) {}
static inline void analogWrite(uint8_t pin, int v) { les_analog_write(pin, constrain(v, 0, 255)); }
static inline void analogWriteResolution(uint8_t) {}
static inline void tone(uint8_t pin, unsigned hz, unsigned long duration = 0) { les_tone(pin, hz); if (duration) { delay(duration); les_no_tone(pin); } }
static inline void noTone(uint8_t pin) { les_no_tone(pin); }
static inline void noInterrupts() {}
static inline void interrupts() {}
static inline void randomSeed(unsigned long s) { srand((unsigned)s); }
static inline long random(long hi) { return hi <= 0 ? 0 : (long)(((unsigned long long)rand() * hi) / ((unsigned long long)RAND_MAX + 1)); }
static inline long random(long lo, long hi) { return lo >= hi ? lo : lo + random(hi - lo); }
static inline uint32_t esp_random() { return (uint32_t)rand() * 2654435761u; }
static inline unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeout = 1000000UL) {
  unsigned long t0 = micros();
  while (digitalRead(pin) == state) { if (micros() - t0 > timeout) return 0; delayMicroseconds(1); }
  while (digitalRead(pin) != state) { if (micros() - t0 > timeout) return 0; delayMicroseconds(1); }
  unsigned long s = micros();
  while (digitalRead(pin) == state) { if (micros() - t0 > timeout) return 0; delayMicroseconds(1); }
  return micros() - s;
}
static inline unsigned long pulseInLong(uint8_t pin, uint8_t state, unsigned long timeout = 1000000UL) { return pulseIn(pin, state, timeout); }
static inline void shiftOut(uint8_t data, uint8_t clock, uint8_t order, uint8_t val) { for (int i = 0; i < 8; i++) { digitalWrite(data, (order == LSBFIRST ? (val >> i) : (val >> (7 - i))) & 1); digitalWrite(clock, HIGH); digitalWrite(clock, LOW); } }
static inline uint8_t shiftIn(uint8_t data, uint8_t clock, uint8_t order) { uint8_t v = 0; for (int i = 0; i < 8; i++) { digitalWrite(clock, HIGH); int b = digitalRead(data); if (order == LSBFIRST) v |= b << i; else v |= b << (7 - i); digitalWrite(clock, LOW); } return v; }

// LEDC (PWM): both the 2.x (setup/attachPin) and 3.x (attach) APIs
struct les_ledc_t { int pin; int bits; unsigned freq; };
static les_ledc_t les_ledc_ch[16];
static inline double ledcSetup(uint8_t ch, double freq, uint8_t bits) { if (ch < 16) { les_ledc_ch[ch].bits = bits; les_ledc_ch[ch].freq = (unsigned)freq; les_ledc_ch[ch].pin = -1; } return freq; }
static inline void ledcAttachPin(uint8_t pin, uint8_t ch) { if (ch < 16) { les_ledc_ch[ch].pin = pin; pinMode(pin, OUTPUT); } }
static inline void ledcDetachPin(uint8_t pin) { for (auto& c : les_ledc_ch) if (c.pin == pin) c.pin = -1; }
static inline void ledcWrite(uint8_t chOrPin, uint32_t duty) {
  for (int i = 0; i < 16; i++) if (les_ledc_ch[i].pin == chOrPin && les_ledc_ch[i].pin >= 0) { uint32_t m = (1u << les_ledc_ch[i].bits) - 1; les_analog_write(chOrPin, (int)((uint64_t)duty * 255 / (m ? m : 1))); return; }
  if (chOrPin < 16 && les_ledc_ch[chOrPin].pin >= 0) { uint32_t m = (1u << les_ledc_ch[chOrPin].bits) - 1; les_analog_write(les_ledc_ch[chOrPin].pin, (int)((uint64_t)duty * 255 / (m ? m : 1))); }
}
static inline bool ledcAttach(uint8_t pin, double freq, uint8_t bits) { for (int i = 0; i < 16; i++) if (les_ledc_ch[i].pin < 0 || (les_ledc_ch[i].bits == 0 && les_ledc_ch[i].freq == 0)) { les_ledc_ch[i] = {pin, bits, (unsigned)freq}; pinMode(pin, OUTPUT); return true; } return false; }
static inline uint32_t ledcWriteTone(uint8_t chOrPin, uint32_t freq) { int pin = chOrPin < 16 && les_ledc_ch[chOrPin].pin >= 0 ? les_ledc_ch[chOrPin].pin : chOrPin; if (freq) les_tone(pin, freq); else les_no_tone(pin); return freq; }
static struct les_ledc_init { les_ledc_init() { for (auto& c : les_ledc_ch) c = {-1, 0, 0}; } } les_ledc_init_inst;

// ---------------------------------------------------------------- interrupts and hardware timers (handlers are called by the host between instructions)
typedef void (*les_isr_fn)(void);
static les_isr_fn les_isr_table[48]; static void (*les_isr_arg_table[48])(void*); static void* les_isr_arg[48];
static inline int les_isr_slot(uint8_t pin) { return pin < 48 ? pin : 0; }
static inline void attachInterrupt(uint8_t pin, les_isr_fn fn, int mode) { les_isr_table[les_isr_slot(pin)] = fn; les_isr_arg_table[les_isr_slot(pin)] = 0; les_attach_isr(pin, les_isr_slot(pin), mode); }
static inline void attachInterruptArg(uint8_t pin, void (*fn)(void*), void* arg, int mode) { les_isr_table[les_isr_slot(pin)] = 0; les_isr_arg_table[les_isr_slot(pin)] = fn; les_isr_arg[les_isr_slot(pin)] = arg; les_attach_isr(pin, les_isr_slot(pin), mode); }
static inline void detachInterrupt(uint8_t pin) { les_isr_table[les_isr_slot(pin)] = 0; les_isr_arg_table[les_isr_slot(pin)] = 0; les_detach_isr(pin); }
extern "C" __attribute__((export_name("les_call_isr"))) inline void les_call_isr(int idx) { if (idx >= 0 && idx < 48) { if (les_isr_table[idx]) les_isr_table[idx](); else if (les_isr_arg_table[idx]) les_isr_arg_table[idx](les_isr_arg[idx]); } }

struct hw_timer_t { int idx; double tickUs; les_isr_fn fn; uint64_t alarm; bool reload; bool on; };
static hw_timer_t les_timers[4]; static int les_timer_n = 0;
static inline hw_timer_t* timerBegin(uint8_t num, uint16_t divider, bool) { hw_timer_t* t = &les_timers[les_timer_n % 4]; t->idx = les_timer_n++ % 4; (void)num; t->tickUs = divider / 80.0; t->fn = 0; t->alarm = 0; t->reload = false; t->on = false; return t; }
static inline hw_timer_t* timerBegin(uint32_t freq) { hw_timer_t* t = &les_timers[les_timer_n % 4]; t->idx = les_timer_n++ % 4; t->tickUs = 1e6 / (freq ? freq : 1); t->fn = 0; t->alarm = 0; t->reload = false; t->on = false; return t; }
static inline void les_timer_apply(hw_timer_t* t) { les_timer_set(t->idx, t->alarm * t->tickUs, t->reload ? 1 : 0, t->on && t->alarm ? 1 : 0); }
static inline void timerAttachInterrupt(hw_timer_t* t, les_isr_fn fn, bool = true) { t->fn = fn; }
static inline void timerAlarmWrite(hw_timer_t* t, uint64_t v, bool reload) { t->alarm = v; t->reload = reload; if (t->on) les_timer_apply(t); }
static inline void timerAlarmEnable(hw_timer_t* t) { t->on = true; les_timer_apply(t); }
static inline void timerAlarmDisable(hw_timer_t* t) { t->on = false; les_timer_apply(t); }
static inline void timerAlarm(hw_timer_t* t, uint64_t v, bool reload, uint64_t) { t->alarm = v; t->reload = reload; t->on = true; les_timer_apply(t); }
static inline void timerStart(hw_timer_t*) {} static inline void timerStop(hw_timer_t* t) { t->on = false; les_timer_apply(t); } static inline void timerEnd(hw_timer_t* t) { t->on = false; les_timer_apply(t); }
extern "C" __attribute__((export_name("les_call_timer"))) inline void les_call_timer(int idx) { if (idx >= 0 && idx < 4 && les_timers[idx].fn) les_timers[idx].fn(); }

// ---------------------------------------------------------------- String (Arduino-compatible)
class String {
 public:
  String() {} String(const char* s) : s_(s ? s : "") {} String(const __FlashStringHelper* f) : s_(f ? (const char*)f : "") {} String(const String& o) : s_(o.s_) {} String(char c) : s_(1, c) {}
  String(const std::string& s) : s_(s) {}
  explicit String(unsigned char v, unsigned char base = 10) { s_ = num((unsigned long)v, base); } explicit String(int v, unsigned char base = 10) { s_ = v < 0 && base == 10 ? "-" + num((unsigned long)-(long)v, base) : num((unsigned long)v, base); }
  explicit String(unsigned int v, unsigned char base = 10) { s_ = num(v, base); } explicit String(long v, unsigned char base = 10) { s_ = v < 0 && base == 10 ? "-" + num((unsigned long)-v, base) : num((unsigned long)v, base); }
  explicit String(unsigned long v, unsigned char base = 10) { s_ = num(v, base); }
  explicit String(float v, unsigned char d = 2) { s_ = fmt((double)v, d); } explicit String(double v, unsigned char d = 2) { s_ = fmt(v, d); }
  String& operator=(const String& o) { s_ = o.s_; return *this; } String& operator=(const char* s) { s_ = s ? s : ""; return *this; }
  unsigned int length() const { return (unsigned)s_.size(); } const char* c_str() const { return s_.c_str(); } bool isEmpty() const { return s_.empty(); }
  char charAt(unsigned i) const { return i < s_.size() ? s_[i] : 0; } char operator[](unsigned i) const { return charAt(i); } char& operator[](unsigned i) { return s_[i]; }
  void setCharAt(unsigned i, char c) { if (i < s_.size()) s_[i] = c; }
  bool concat(const __FlashStringHelper* f) { if (f) s_ += (const char*)f; return true; } String& operator+=(const __FlashStringHelper* f) { concat(f); return *this; } bool concat(const String& o) { s_ += o.s_; return true; } bool concat(const char* c) { if (c) s_ += c; return true; } bool concat(char c) { s_ += c; return true; }
  bool concat(int v) { s_ += String(v).s_; return true; } bool concat(unsigned v) { s_ += String(v).s_; return true; } bool concat(long v) { s_ += String(v).s_; return true; } bool concat(unsigned long v) { s_ += String(v).s_; return true; } bool concat(float v) { s_ += String(v).s_; return true; } bool concat(double v) { s_ += String(v).s_; return true; }
  String& operator+=(const String& o) { s_ += o.s_; return *this; } String& operator+=(const char* c) { concat(c); return *this; } String& operator+=(char c) { s_ += c; return *this; }
  String& operator+=(int v) { concat(v); return *this; } String& operator+=(unsigned v) { concat(v); return *this; } String& operator+=(long v) { concat(v); return *this; } String& operator+=(unsigned long v) { concat(v); return *this; } String& operator+=(float v) { concat(v); return *this; } String& operator+=(double v) { concat(v); return *this; }
  friend String operator+(const String& a, const String& b) { String r(a); r.s_ += b.s_; return r; } friend String operator+(const String& a, const char* b) { String r(a); r += b; return r; } friend String operator+(const char* a, const String& b) { String r(a); r.s_ += b.s_; return r; }
  friend String operator+(const String& a, char b) { String r(a); r += b; return r; } friend String operator+(const String& a, int b) { String r(a); r += b; return r; } friend String operator+(const String& a, unsigned b) { String r(a); r += b; return r; } friend String operator+(const String& a, long b) { String r(a); r += b; return r; } friend String operator+(const String& a, unsigned long b) { String r(a); r += b; return r; } friend String operator+(const String& a, float b) { String r(a); r += b; return r; } friend String operator+(const String& a, double b) { String r(a); r += b; return r; }
  int compareTo(const String& o) const { return s_.compare(o.s_); } bool equals(const String& o) const { return s_ == o.s_; } bool equals(const char* c) const { return s_ == (c ? c : ""); }
  bool equalsIgnoreCase(const String& o) const { return lower(s_) == lower(o.s_); }
  bool operator==(const String& o) const { return s_ == o.s_; } bool operator==(const char* c) const { return equals(c); } bool operator!=(const String& o) const { return s_ != o.s_; } bool operator!=(const char* c) const { return !equals(c); }
  bool operator<(const String& o) const { return s_ < o.s_; } bool operator>(const String& o) const { return s_ > o.s_; } bool operator<=(const String& o) const { return s_ <= o.s_; } bool operator>=(const String& o) const { return s_ >= o.s_; }
  bool startsWith(const String& p) const { return s_.rfind(p.s_, 0) == 0; } bool endsWith(const String& p) const { return s_.size() >= p.s_.size() && s_.compare(s_.size() - p.s_.size(), p.s_.size(), p.s_) == 0; }
  int indexOf(char c, unsigned from = 0) const { size_t p = s_.find(c, from); return p == std::string::npos ? -1 : (int)p; } int indexOf(const String& t, unsigned from = 0) const { size_t p = s_.find(t.s_, from); return p == std::string::npos ? -1 : (int)p; }
  int lastIndexOf(char c) const { size_t p = s_.rfind(c); return p == std::string::npos ? -1 : (int)p; } int lastIndexOf(const String& t) const { size_t p = s_.rfind(t.s_); return p == std::string::npos ? -1 : (int)p; }
  String substring(unsigned from) const { return from >= s_.size() ? String() : String(s_.substr(from)); } String substring(unsigned from, unsigned to) const { if (from > to) std::swap(from, to); return from >= s_.size() ? String() : String(s_.substr(from, to - from)); }
  void replace(const String& a, const String& b) { if (a.s_.empty()) return; size_t p = 0; while ((p = s_.find(a.s_, p)) != std::string::npos) { s_.replace(p, a.s_.size(), b.s_); p += b.s_.size(); } } void replace(char a, char b) { for (auto& c : s_) if (c == a) c = b; }
  void remove(unsigned idx) { if (idx < s_.size()) s_.erase(idx); } void remove(unsigned idx, unsigned n) { if (idx < s_.size()) s_.erase(idx, n); }
  void toUpperCase() { for (auto& c : s_) c = (char)toupper((unsigned char)c); } void toLowerCase() { for (auto& c : s_) c = (char)tolower((unsigned char)c); }
  void trim() { size_t b = s_.find_first_not_of(" \t\r\n"); if (b == std::string::npos) { s_.clear(); return; } size_t e = s_.find_last_not_of(" \t\r\n"); s_ = s_.substr(b, e - b + 1); }
  long toInt() const { return strtol(s_.c_str(), 0, 10); } float toFloat() const { return (float)strtod(s_.c_str(), 0); } double toDouble() const { return strtod(s_.c_str(), 0); }
  bool reserve(unsigned n) { s_.reserve(n); return true; } void clear() { s_.clear(); } void getBytes(unsigned char* b, unsigned n, unsigned i = 0) const { if (!n) return; size_t k = i < s_.size() ? std::min<size_t>(n - 1, s_.size() - i) : 0; memcpy(b, s_.data() + (i < s_.size() ? i : 0), k); b[k] = 0; }
  void toCharArray(char* b, unsigned n, unsigned i = 0) const { getBytes((unsigned char*)b, n, i); } const std::string& std_() const { return s_; }
 private:
  static std::string lower(std::string x) { for (auto& c : x) c = (char)tolower((unsigned char)c); return x; }
  static std::string num(unsigned long v, unsigned char base) { if (base < 2) base = 10; char b[40]; int i = 39; b[i] = 0; if (!v) b[--i] = '0'; while (v) { int d = v % base; b[--i] = (char)(d < 10 ? '0' + d : 'A' + d - 10); v /= base; } return std::string(b + i); }
  static std::string fmt(double v, unsigned char d) { char b[64]; snprintf(b, sizeof b, "%.*f", d, v); return b; }
  std::string s_;
};

// ---------------------------------------------------------------- Print / Stream / Serial
class Print;
class Printable { public: virtual ~Printable() {} virtual size_t printTo(Print& p) const = 0; };
class Print {
 public:
  virtual ~Print() {}
  virtual size_t write(uint8_t c) = 0;
  virtual size_t write(const uint8_t* b, size_t n) { size_t k = 0; while (n--) k += write(*b++); return k; }
  size_t write(const char* s) { return s ? write((const uint8_t*)s, strlen(s)) : 0; } size_t write(const char* b, size_t n) { return write((const uint8_t*)b, n); }
  size_t print(const Printable& x) { return x.printTo(*this); }
  size_t print(const __FlashStringHelper* f) { return write((const char*)f); } size_t print(const char* s) { return write(s); } size_t print(const String& s) { return write((const uint8_t*)s.c_str(), s.length()); } size_t print(char c) { return write((uint8_t)c); }
  size_t print(unsigned char v, int base = DEC) { return printNum((unsigned long)v, base); } size_t print(int v, int base = DEC) { return printSigned(v, base); } size_t print(unsigned int v, int base = DEC) { return printNum(v, base); }
  size_t print(long v, int base = DEC) { return printSigned(v, base); } size_t print(unsigned long v, int base = DEC) { return printNum(v, base); }
  size_t print(long long v, int base = DEC) { return printSigned(v, base); } size_t print(unsigned long long v, int base = DEC) { return printNum(v, base); }
  size_t print(double v, int digits = 2) { char b[64]; if (isnan(v)) return write("nan"); if (isinf(v)) return write("inf"); snprintf(b, sizeof b, "%.*f", digits, v); return write(b); }
  size_t println() { return write("\r\n"); }
  template <typename T> size_t println(T v) { size_t n = print(v); return n + println(); }
  template <typename T, typename B> size_t println(T v, B b) { size_t n = print(v, b); return n + println(); }
  size_t printf(const char* fmt, ...) __attribute__((format(printf, 2, 3))) { char b[256]; va_list a; va_start(a, fmt); int n = vsnprintf(b, sizeof b, fmt, a); va_end(a); if (n >= (int)sizeof b) { std::string big((size_t)n + 1, 0); va_start(a, fmt); vsnprintf(&big[0], big.size(), fmt, a); va_end(a); return write((const uint8_t*)big.c_str(), (size_t)n); } return write((const uint8_t*)b, (size_t)(n < 0 ? 0 : n)); }
  virtual void flush() {}
 private:
  size_t printSigned(long long v, int base) { if (base == 10 && v < 0) { return write('-') + printNum((unsigned long long)-v, 10); } return printNum((unsigned long long)v, base); }
  size_t printNum(unsigned long long v, int base) { if (base < 2) base = 10; char b[72]; int i = 71; b[i] = 0; if (!v) b[--i] = '0'; while (v) { int d = (int)(v % (unsigned)base); b[--i] = (char)(d < 10 ? '0' + d : 'A' + d - 10); v /= (unsigned)base; } return write(b + i); }
};

class Stream : public Print {
 public:
  virtual int available() = 0; virtual int read() = 0; virtual int peek() = 0;
  void setTimeout(unsigned long ms) { timeout_ = ms; } unsigned long getTimeout() const { return timeout_; }
  size_t readBytes(char* b, size_t n) { size_t k = 0; while (k < n) { int c = timedRead(); if (c < 0) break; b[k++] = (char)c; } return k; }
  size_t readBytes(uint8_t* b, size_t n) { return readBytes((char*)b, n); }
  size_t readBytesUntil(char t, char* b, size_t n) { size_t k = 0; while (k < n) { int c = timedRead(); if (c < 0 || c == t) break; b[k++] = (char)c; } return k; }
  String readString() { String s; int c; while ((c = timedRead()) >= 0) s += (char)c; return s; }
  String readStringUntil(char t) { String s; int c; while ((c = timedRead()) >= 0 && c != t) s += (char)c; return s; }
  long parseInt() { int c = skipToNum(); if (c < 0) return 0; bool neg = false; long v = 0; if (c == '-') { neg = true; read(); } while ((c = peekTimed()) >= '0' && c <= '9') { v = v * 10 + (c - '0'); read(); } return neg ? -v : v; }
  float parseFloat() { int c = skipToNum(); if (c < 0) return 0; std::string t; if (c == '-') { t += '-'; read(); } bool dot = false; while ((c = peekTimed()) >= 0 && ((c >= '0' && c <= '9') || (c == '.' && !dot))) { if (c == '.') dot = true; t += (char)c; read(); } return (float)atof(t.c_str()); }
  bool find(const char* target) { size_t n = strlen(target), k = 0; if (!n) return true; int c; while ((c = timedRead()) >= 0) { if (c == target[k]) { if (++k == n) return true; } else k = c == target[0] ? 1 : 0; } return false; }
 protected:
  int timedRead() { unsigned long t0 = millis(); do { if (available() > 0) return read(); delay(1); } while (millis() - t0 < timeout_); return -1; }
  int peekTimed() { unsigned long t0 = millis(); do { if (available() > 0) return peek(); delay(1); } while (millis() - t0 < timeout_); return -1; }
  int skipToNum() { int c; while ((c = peekTimed()) >= 0 && c != '-' && (c < '0' || c > '9')) read(); return c; }
  unsigned long timeout_ = 1000;
};

class HardwareSerial : public Stream {
 public:
  explicit HardwareSerial(int p) : port_(p) {}
  void begin(unsigned long = 115200, uint32_t = 0, int8_t = -1, int8_t = -1, bool = false) { on_ = true; } void end() { on_ = false; }
  size_t write(uint8_t c) override { les_serial_write(port_, (const char*)&c, 1); return 1; }
  size_t write(const uint8_t* b, size_t n) override { if (n) les_serial_write(port_, (const char*)b, (int)n); return n; }
  using Print::write;
  int available() override { return les_serial_available(port_); } int read() override { return les_serial_read(port_, 1); } int peek() override { return les_serial_read(port_, 0); }
  void flush() override {} operator bool() const { return true; } void setDebugOutput(bool) {} void setRxBufferSize(size_t) {}
 private:
  int port_; bool on_ = false;
};
inline HardwareSerial Serial(0); inline HardwareSerial Serial1(1); inline HardwareSerial Serial2(2);
#define SERIAL_8N1 0x800001c

// ---------------------------------------------------------------- I2C (Wire)
class TwoWire : public Stream {
 public:
  explicit TwoWire(int bus) : bus_(bus) {}
  bool begin(int sda = -1, int scl = -1, uint32_t = 100000) { les_i2c_begin(bus_, sda, scl, -1); return true; }
  bool begin(uint8_t addr, int sda = -1, int scl = -1, uint32_t = 100000) { les_i2c_begin(bus_, sda, scl, addr); slave_ = true; return true; }
  void end() {} bool setClock(uint32_t) { return true; } void setTimeOut(uint16_t) {}
  void beginTransmission(int addr) { addr_ = addr; tx_n_ = 0; }
  size_t write(uint8_t c) override { if (inReq_) { if (rep_n_ < 256) rep_[rep_n_++] = c; return 1; } if (tx_n_ < 256) tx_[tx_n_++] = c; return 1; }
  size_t write(const uint8_t* b, size_t n) override { size_t k = 0; while (n--) k += write(*b++); return k; } using Print::write;
  uint8_t endTransmission(bool = true) { return (uint8_t)les_i2c_write(bus_, addr_, tx_, tx_n_); }
  uint8_t requestFrom(int addr, int qty, bool = true) { if (qty > 255) qty = 255; rx_n_ = (uint8_t)les_i2c_read(bus_, addr, rx_, qty); rx_i_ = 0; return rx_n_; }
  uint8_t requestFrom(int addr, size_t qty, bool stop = true) { return requestFrom(addr, (int)qty, stop); } uint8_t requestFrom(uint8_t addr, uint8_t qty, uint8_t stop) { return requestFrom((int)addr, (int)qty, stop != 0); }
  int available() override { return rx_n_ - rx_i_; } int read() override { return rx_i_ < rx_n_ ? rx_[rx_i_++] : -1; } int peek() override { return rx_i_ < rx_n_ ? rx_[rx_i_] : -1; }
  void onReceive(void (*f)(int)) { onRecv_ = f; } void onRequest(void (*f)()) { onReq_ = f; }
  // called by the host when a master addresses this board as a slave
  uint8_t* hostRx() { return rxs_; } void hostDeliver(int n) { memcpy(rx_, rxs_, n); rx_n_ = (uint8_t)n; rx_i_ = 0; if (onRecv_) onRecv_(n); }
  int hostRequest() { rep_n_ = 0; inReq_ = true; if (onReq_) onReq_(); inReq_ = false; return rep_n_; } uint8_t* hostReply() { return rep_; }
 private:
  int bus_; int addr_ = 0; uint8_t tx_[256]; int tx_n_ = 0; uint8_t rx_[256]; uint8_t rx_n_ = 0, rx_i_ = 0; uint8_t rxs_[256]; uint8_t rep_[256]; int rep_n_ = 0; bool inReq_ = false, slave_ = false; void (*onRecv_)(int) = 0; void (*onReq_)() = 0;
};
inline TwoWire Wire(0); inline TwoWire Wire1(1);
extern "C" __attribute__((export_name("les_wire_rxbuf"))) inline uint8_t* les_wire_rxbuf(int bus) { return (bus ? Wire1 : Wire).hostRx(); }
extern "C" __attribute__((export_name("les_wire_deliver"))) inline void les_wire_deliver(int bus, int n) { (bus ? Wire1 : Wire).hostDeliver(n); }
extern "C" __attribute__((export_name("les_wire_request"))) inline int les_wire_request(int bus) { return (bus ? Wire1 : Wire).hostRequest(); }
extern "C" __attribute__((export_name("les_wire_replybuf"))) inline uint8_t* les_wire_replybuf(int bus) { return (bus ? Wire1 : Wire).hostReply(); }

// ---------------------------------------------------------------- SPI (no virtual SPI devices exist: transfers return 0xFF)
#define SPI_MODE0 0
#define SPI_MODE1 1
#define SPI_MODE2 2
#define SPI_MODE3 3
struct SPISettings { SPISettings(uint32_t = 1000000, uint8_t = MSBFIRST, uint8_t = SPI_MODE0) {} };
class SPIClass { public: void begin(int = -1, int = -1, int = -1, int = -1) {} void end() {} void beginTransaction(SPISettings) {} void endTransaction() {} void setFrequency(uint32_t) {} void setDataMode(uint8_t) {} void setBitOrder(uint8_t) {}
  uint8_t transfer(uint8_t v) { return (uint8_t)les_spi_transfer(v); } uint16_t transfer16(uint16_t v) { return (uint16_t)((transfer(v >> 8) << 8) | transfer(v & 0xff)); } void transfer(void* b, size_t n) { uint8_t* p = (uint8_t*)b; while (n--) { *p = transfer(*p); p++; } } };
inline SPIClass SPI;

// ---------------------------------------------------------------- Servo
class Servo {
 public:
  uint8_t attach(int pin, int minUs = 544, int maxUs = 2400) { pin_ = pin; min_ = minUs; max_ = maxUs; pinMode(pin, OUTPUT); return 1; }
  uint8_t attach(int pin, int, int minUs, int maxUs) { return attach(pin, minUs, maxUs); } void detach() { pin_ = -1; } bool attached() const { return pin_ >= 0; }
  void write(int a) { if (a > 180) { writeMicroseconds(a); return; } a = constrain(a, 0, 180); angle_ = a; us_ = min_ + (long)(max_ - min_) * a / 180; if (pin_ >= 0) les_servo(pin_, a); }
  void writeMicroseconds(int us) { us_ = constrain(us, min_, max_); angle_ = (int)((long)(us_ - min_) * 180 / (max_ - min_)); if (pin_ >= 0) les_servo(pin_, angle_); }
  int read() const { return angle_; } int readMicroseconds() const { return us_; }
 private:
  int pin_ = -1, min_ = 544, max_ = 2400, angle_ = 0, us_ = 1500;
};

// ---------------------------------------------------------------- LiquidCrystal (HD44780, 4-bit): decoded by the host, shown on the wired display part
class LiquidCrystal : public Print {
 public:
  LiquidCrystal(uint8_t rs, uint8_t en, uint8_t d4, uint8_t d5, uint8_t d6, uint8_t d7) : p_{rs, en, d4, d5, d6, d7} {}
  LiquidCrystal(uint8_t rs, uint8_t, uint8_t en, uint8_t d4, uint8_t d5, uint8_t d6, uint8_t d7) : p_{rs, en, d4, d5, d6, d7} {}
  void begin(uint8_t cols, uint8_t rows, uint8_t = 0) { op(0, cols, rows); } void clear() { op(1, 0, 0); } void home() { op(2, 0, 0); }
  void setCursor(uint8_t col, uint8_t row) { op(2, col, row); } size_t write(uint8_t c) override { op(3, c, 0); return 1; } using Print::write;
  void display() {} void noDisplay() {} void cursor() {} void noCursor() {} void blink() {} void noBlink() {} void scrollDisplayLeft() {} void scrollDisplayRight() {} void autoscroll() {} void noAutoscroll() {} void leftToRight() {} void rightToLeft() {} void createChar(uint8_t, uint8_t*) {}
 private:
  void op(int o, int a, int b) { les_lcd(p_[0], p_[1], p_[2], p_[3], p_[4], p_[5], o, a, b); } int p_[6];
};

// ---------------------------------------------------------------- Preferences (flash key/value) and EEPROM
class Preferences {
 public:
  bool begin(const char* ns, bool = false) { ns_ = ns ? ns : ""; return true; } void end() {} void clear() { les_nvm_clear((ns_ + "/").c_str()); } bool remove(const char* k) { les_nvm_del(key(k).c_str()); return true; }
  bool isKey(const char* k) { uint8_t b[1]; return les_nvm_get(key(k).c_str(), b, 0) >= 0; }
  size_t putInt(const char* k, int32_t v) { return put(k, v); } size_t putUInt(const char* k, uint32_t v) { return put(k, v); } size_t putLong(const char* k, int32_t v) { return put(k, v); } size_t putULong(const char* k, uint32_t v) { return put(k, v); }
  size_t putShort(const char* k, int16_t v) { return put(k, v); } size_t putUShort(const char* k, uint16_t v) { return put(k, v); } size_t putChar(const char* k, int8_t v) { return put(k, v); } size_t putUChar(const char* k, uint8_t v) { return put(k, v); }
  size_t putFloat(const char* k, float v) { return put(k, v); } size_t putDouble(const char* k, double v) { return put(k, v); } size_t putBool(const char* k, bool v) { return put(k, v); }
  size_t putString(const char* k, const String& v) { les_nvm_set(key(k).c_str(), (const uint8_t*)v.c_str(), (int)v.length()); return v.length(); } size_t putBytes(const char* k, const void* p, size_t n) { les_nvm_set(key(k).c_str(), (const uint8_t*)p, (int)n); return n; }
  int32_t getInt(const char* k, int32_t d = 0) { return get(k, d); } uint32_t getUInt(const char* k, uint32_t d = 0) { return get(k, d); } int32_t getLong(const char* k, int32_t d = 0) { return get(k, d); } uint32_t getULong(const char* k, uint32_t d = 0) { return get(k, d); }
  int16_t getShort(const char* k, int16_t d = 0) { return get(k, d); } uint16_t getUShort(const char* k, uint16_t d = 0) { return get(k, d); } int8_t getChar(const char* k, int8_t d = 0) { return get(k, d); } uint8_t getUChar(const char* k, uint8_t d = 0) { return get(k, d); }
  float getFloat(const char* k, float d = 0) { return get(k, d); } double getDouble(const char* k, double d = 0) { return get(k, d); } bool getBool(const char* k, bool d = false) { return get(k, d); }
  String getString(const char* k, const String& d = String()) { uint8_t b[512]; int n = les_nvm_get(key(k).c_str(), b, 511); if (n < 0) return d; b[n] = 0; return String((const char*)b); }
  size_t getBytes(const char* k, void* p, size_t cap) { int n = les_nvm_get(key(k).c_str(), (uint8_t*)p, (int)cap); return n < 0 ? 0 : (size_t)n; }
 private:
  std::string key(const char* k) { return ns_ + "/" + k; }
  template <typename T> size_t put(const char* k, T v) { les_nvm_set(key(k).c_str(), (const uint8_t*)&v, sizeof v); return sizeof v; }
  template <typename T> T get(const char* k, T d) { T v; int n = les_nvm_get(key(k).c_str(), (uint8_t*)&v, sizeof v); return n == (int)sizeof v ? v : d; }
  std::string ns_;
};
class EEPROMClass {
 public:
  bool begin(size_t size) { n_ = size > 4096 ? 4096 : size; memset(m_, 0xff, sizeof m_); les_nvm_get("eeprom", m_, (int)n_); return true; }
  uint8_t read(int a) { return a >= 0 && (size_t)a < n_ ? m_[a] : 0; } void write(int a, uint8_t v) { if (a >= 0 && (size_t)a < n_) m_[a] = v; } void update(int a, uint8_t v) { write(a, v); }
  bool commit() { les_nvm_set("eeprom", m_, (int)n_); return true; } void end() { commit(); } size_t length() { return n_; }
  template <typename T> T& get(int a, T& t) { if (a >= 0 && (size_t)a + sizeof(T) <= n_) memcpy(&t, m_ + a, sizeof(T)); return t; } template <typename T> const T& put(int a, const T& t) { if (a >= 0 && (size_t)a + sizeof(T) <= n_) memcpy(m_ + a, &t, sizeof(T)); return t; }
 private:
  uint8_t m_[4096]; size_t n_ = 0;
};
inline EEPROMClass EEPROM;

// ---------------------------------------------------------------- simulated network and sensor libraries (behavioural models in the host)
// Wi-Fi and MQTT are simulated: no packet leaves this computer, any credentials are accepted, the broker is virtual (see the capability matrix).
struct les_args_t {
  les_arg a[6]; int n = 0;
  void add(double v) { if (n < 6) a[n++] = {v, 0, 0}; } void add(const char* s) { if (n < 6) a[n++] = {0, (uint32_t)(uintptr_t)(s ? s : ""), 1}; } void add(const String& s) { add(s.c_str()); }
};
static int les_next_obj = 1;
inline double les_call(int obj, const char* kind, const char* m, const les_args_t& x = les_args_t()) { return les_lib(obj, kind, m, x.a, x.n); }
inline std::string les_call_str(int obj, const char* kind, const char* m, const les_args_t& x = les_args_t()) { char b[96]; int n = les_lib_str(obj, kind, m, x.a, x.n, b, sizeof b - 1); if (n < 0) n = 0; b[n] = 0; return b; }

typedef enum { WL_NO_SHIELD = 255, WL_IDLE_STATUS = 0, WL_NO_SSID_AVAIL = 1, WL_SCAN_COMPLETED = 2, WL_CONNECTED = 3, WL_CONNECT_FAILED = 4, WL_CONNECTION_LOST = 5, WL_DISCONNECTED = 6 } wl_status_t;
typedef enum { WIFI_OFF = 0, WIFI_STA = 1, WIFI_AP = 2, WIFI_AP_STA = 3 } wifi_mode_t;
class IPAddress : public Printable {
 public:
  IPAddress() { o_[0] = o_[1] = o_[2] = o_[3] = 0; } IPAddress(uint8_t a, uint8_t b, uint8_t c, uint8_t d) { o_[0] = a; o_[1] = b; o_[2] = c; o_[3] = d; }
  explicit IPAddress(const std::string& s) { unsigned a = 0, b = 0, c = 0, d = 0; sscanf(s.c_str(), "%u.%u.%u.%u", &a, &b, &c, &d); o_[0] = (uint8_t)a; o_[1] = (uint8_t)b; o_[2] = (uint8_t)c; o_[3] = (uint8_t)d; }
  uint8_t operator[](int i) const { return o_[i & 3]; } String toString() const { char b[20]; snprintf(b, sizeof b, "%u.%u.%u.%u", o_[0], o_[1], o_[2], o_[3]); return String(b); }
  size_t printTo(Print& p) const override { return p.print(toString()); } bool operator==(const IPAddress& o) const { return memcmp(o_, o.o_, 4) == 0; }
 private:
  uint8_t o_[4];
};
class WiFiClass {
 public:
  wl_status_t begin(const char* ssid = "", const char* pass = nullptr) { les_args_t x; x.add(ssid); x.add(pass); return (wl_status_t)(int)les_call(0, "wifi", "begin", x); }
  wl_status_t status() { return (wl_status_t)(int)les_call(0, "wifi", "status"); } bool isConnected() { return les_call(0, "wifi", "isConnected") != 0; }
  IPAddress localIP() { return IPAddress(les_call_str(0, "wifi", "localIP")); } String SSID() { return String(les_call_str(0, "wifi", "SSID")); } int32_t RSSI() { return (int32_t)les_call(0, "wifi", "RSSI"); } String macAddress() { return String(les_call_str(0, "wifi", "macAddress")); }
  bool disconnect(bool = false, bool = false) { return les_call(0, "wifi", "disconnect") != 0; } bool mode(wifi_mode_t) { return true; } void setAutoReconnect(bool) {} bool setSleep(bool) { return true; } void setHostname(const char*) {} void persistent(bool) {}
};
inline WiFiClass WiFi;
class WiFiClient { public: WiFiClient() {} };
class PubSubClient;
static PubSubClient* les_mqtt_objs[8];
class PubSubClient {
 public:
  PubSubClient() { reg(); } explicit PubSubClient(WiFiClient&) { reg(); } PubSubClient(const char*, uint16_t, WiFiClient&) { reg(); }
  PubSubClient& setServer(const char* host, uint16_t port) { les_args_t x; x.add(host); x.add((double)port); les_call(id_, "PubSubClient", "setServer", x); return *this; }
  PubSubClient& setCallback(void (*cb)(char*, uint8_t*, unsigned int)) { cb_ = cb; les_call(id_, "PubSubClient", "setCallback"); return *this; }
  PubSubClient& setKeepAlive(uint16_t) { return *this; } PubSubClient& setSocketTimeout(uint16_t) { return *this; } bool setBufferSize(uint16_t) { return true; }
  bool connect(const char* id, const char* = nullptr, const char* = nullptr) { les_args_t x; x.add(id); return les_call(id_, "PubSubClient", "connect", x) != 0; }
  bool connected() { return les_call(id_, "PubSubClient", "connected") != 0; } int state() { return (int)les_call(id_, "PubSubClient", "state"); } void disconnect() { les_call(id_, "PubSubClient", "disconnect"); }
  bool publish(const char* topic, const char* payload, bool = false) { les_args_t x; x.add(topic); x.add(payload); return les_call(id_, "PubSubClient", "publish", x) != 0; }
  bool publish(const char* topic, const uint8_t* p, unsigned n, bool = false) { std::string s((const char*)p, n); return publish(topic, s.c_str()); }
  bool subscribe(const char* topic, uint8_t = 0) { les_args_t x; x.add(topic); return les_call(id_, "PubSubClient", "subscribe", x) != 0; } bool unsubscribe(const char* topic) { les_args_t x; x.add(topic); return les_call(id_, "PubSubClient", "unsubscribe", x) != 0; }
  bool loop() { return les_call(id_, "PubSubClient", "loop") != 0; }
  void deliver(char* t, uint8_t* p, unsigned n) { if (cb_) cb_(t, p, n); }
  int id_ = 0;
 private:
  void reg() { id_ = les_next_obj++; if (id_ < 8) les_mqtt_objs[id_] = this; } void (*cb_)(char*, uint8_t*, unsigned int) = nullptr;
};
static char les_scratch_buf[2200] __attribute__((aligned(8)));
extern "C" __attribute__((export_name("les_scratch"))) inline char* les_scratch() { return les_scratch_buf; }
extern "C" __attribute__((export_name("les_mqtt_deliver"))) inline void les_mqtt_deliver(int obj, char* topic, uint8_t* payload, unsigned n) { if (obj > 0 && obj < 8 && les_mqtt_objs[obj]) les_mqtt_objs[obj]->deliver(topic, payload, n); }

// Adafruit BMP280 / SHT31: the chip must be wired to this board's SDA/SCL nets, powered, and answer at the address, exactly as with the real library.
typedef enum { MODE_SLEEP = 0, MODE_FORCED = 1, MODE_NORMAL = 3 } les_bmp_mode;
class Adafruit_BMP280 {
 public:
  enum sensor_sampling { SAMPLING_NONE = 0, SAMPLING_X1 = 1, SAMPLING_X2 = 2, SAMPLING_X4 = 3, SAMPLING_X8 = 4, SAMPLING_X16 = 5 };
  enum sensor_filter { FILTER_OFF = 0, FILTER_X2 = 1, FILTER_X4 = 2, FILTER_X8 = 3, FILTER_X16 = 4 };
  enum standby_duration { STANDBY_MS_1 = 0, STANDBY_MS_63 = 1, STANDBY_MS_125 = 2, STANDBY_MS_250 = 3, STANDBY_MS_500 = 4, STANDBY_MS_1000 = 5, STANDBY_MS_2000 = 6, STANDBY_MS_4000 = 7 };
  enum sensor_mode { MODE_SLEEP = 0, MODE_FORCED = 1, MODE_NORMAL = 3, MODE_SOFT_RESET_CODE = 0xB6 };
  Adafruit_BMP280(TwoWire* = &Wire) { id_ = les_next_obj++; }
  bool begin(uint8_t addr = 0x77, uint8_t = 0x58) { les_args_t x; x.add(addr); return les_call(id_, "Adafruit_BMP280", "begin", x) != 0; }
  float readTemperature() { return (float)les_call(id_, "Adafruit_BMP280", "readTemperature"); } float readPressure() { return (float)les_call(id_, "Adafruit_BMP280", "readPressure"); }
  float readAltitude(float sea = 1013.25f) { les_args_t x; x.add(sea); return (float)les_call(id_, "Adafruit_BMP280", "readAltitude", x); }
  void setSampling(int = MODE_NORMAL, int = SAMPLING_X16, int = SAMPLING_X16, int = FILTER_OFF, int = STANDBY_MS_1) {} void reset() {}
 private:
  int id_;
};
class Adafruit_SHT31 {
 public:
  Adafruit_SHT31(TwoWire* = &Wire) { id_ = les_next_obj++; }
  bool begin(uint8_t addr = 0x44) { les_args_t x; x.add(addr); return les_call(id_, "Adafruit_SHT31", "begin", x) != 0; }
  float readTemperature() { return (float)les_call(id_, "Adafruit_SHT31", "readTemperature"); } float readHumidity() { return (float)les_call(id_, "Adafruit_SHT31", "readHumidity"); }
  void heater(bool) {} bool isHeaterEnabled() { return false; } void reset() {}
 private:
  int id_;
};

// ---------------------------------------------------------------- RTOS delay and a few ESP helpers
typedef uint32_t TickType_t;
static inline void vTaskDelay(TickType_t ticks) { delay(ticks); }
static inline TickType_t xTaskGetTickCount() { return millis(); }
struct les_esp_t { uint32_t getFreeHeap() { return 280000; } uint32_t getHeapSize() { return 320000; } const char* getChipModel() { return "ESP32"; } uint32_t getCpuFreqMHz() { return 240; } uint64_t getEfuseMac() { return 0x4c4553000001ULL; } void restart() { for (;;) delay(1000); } };
inline les_esp_t ESP;
static inline int64_t esp_timer_get_time() { return (int64_t)micros(); }
static inline int temperatureRead() { return 40; }

// ---------------------------------------------------------------- program entry used by the host (Arduino main loop)
void setup(); void loop();
static char les_async_buffer[65536] __attribute__((aligned(16)));  // asyncify save area: suspends the program inside delay() and friends
extern "C" __attribute__((export_name("les_async_buf"))) inline char* les_async_buf() { return les_async_buffer; }
extern "C" __attribute__((export_name("les_run"))) inline void les_run() { setup(); for (;;) { loop(); les_delay_us(0); } }

//! Experiment 1 irrigation controller logic as a BEHAVIORAL model of the lab-manual rule.
//! ASSUMPTION (needs faculty confirmation): pump ON only when adc > 2600, with
//! duty = map(adc, 2600, 4095, 120, 255) using Arduino integer `map` semantics.
//! This is NOT firmware execution; ESP32 firmware mode is unavailable (see capability matrix).

pub const THRESHOLD: u16 = 2600;
pub const ADC_MAX: u16 = 4095;
pub const DUTY_MIN: u8 = 120;
pub const DUTY_MAX: u8 = 255;

pub fn arduino_map(x: i64, in_min: i64, in_max: i64, out_min: i64, out_max: i64) -> i64 {
    (x - in_min) * (out_max - out_min) / (in_max - in_min) + out_min
}

/// Returns PWM duty (0..=255). Inputs above 4095 are clamped (12-bit ADC full scale).
pub fn duty_for_adc(adc: u16) -> u8 {
    if adc <= THRESHOLD { return 0; }
    let a = adc.min(ADC_MAX);
    arduino_map(i64::from(a), i64::from(THRESHOLD), i64::from(ADC_MAX), i64::from(DUTY_MIN), i64::from(DUTY_MAX)) as u8
}

/// Fixed-duty variant from the static example: 191/255 (~75%).
pub const FIXED_DUTY: u8 = 191;

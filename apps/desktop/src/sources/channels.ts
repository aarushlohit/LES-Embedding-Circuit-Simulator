// Graph Studio channel ids with fixed names, and their display labels. Pure module (no React) so Help can list them.
// Created by AarushLohit.
export const CHANNEL_LABELS: Record<string, string> = { 'gpio.D13': 'D13 (PB5)', 'motor.rpm': 'Speed', 'motor.current': 'Current', 'motor.torque': 'Torque', 'motor.power': 'Electrical power',
  'motor.voltage': 'Terminal voltage (avg)', 'motor.duty': 'PWM duty', 'motor.load': 'Pump load torque',
  'vib.adc': 'Raw ADC', 'vib.norm': 'Normalized', 'vib.rms': 'Window RMS', 'vib.score': 'Score (=RMS)', 'vib.streak': 'Streak', 'vib.alarm': 'Alarm' };

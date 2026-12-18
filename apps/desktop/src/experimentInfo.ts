// Detailed, human-written information for every experiment (Info tab). Parts and wiring are NOT written here: they are
// generated from the example's circuit so they cannot drift. Availability, checks and limits for lab experiments come from
// the experiment manifests (packages/experiment-schema/manifests). Nothing here claims hardware measurements: the
// simulator is behavioural/numerical, and each entry says what that means for the experiment.
export type Info = {
  title: string;
  objective: string;
  concepts: string[];
  steps: string[];
  expect: string[];
  tryNext: string[];
  watch: string[];
  /** manifest id (1..15) for lab experiments: availability, manual pages, checks and limits are read from it */
  manifest?: number;
};

export const EXPERIMENT_INFO: Record<string, Info> = {
  blink: {
    title: 'Blink LED', objective: 'Turn an LED on and off from a program: the "hello world" of embedded systems.',
    concepts: ['A GPIO pin set to OUTPUT drives 5 V (HIGH) or 0 V (LOW).', 'A series resistor limits LED current: I ≈ (5 V − Vf) / R. With a red LED (Vf ≈ 2 V) and 220 Ω that is about 14 mA, inside the ~20 mA limit.', 'delay(500) blocks the program for 500 ms, so the LED blinks at 1 Hz (500 ms on, 500 ms off).'],
    steps: ['Press Start.', 'Watch the LED on pin 13 and the Serial Monitor ("LED on" / "LED off").', 'Press Stop; the LED and graphs stop.'],
    expect: ['The LED toggles every 500 ms; the Serial Monitor alternates "LED on" and "LED off".', 'The GPIO graph shows a 1 Hz square wave on pin 13 between 0 V and about 5 V.'],
    tryNext: ['Change both delay() values to 100 and see the 5 Hz blink.', 'Set the resistor to 10 Ω and read the LED current warning (above ~30 mA the simulator warns you).', 'Use the LED "brightness %" manual control to force an intensity: it is labelled manual and is not a measurement.'],
    watch: ['GPIO D13 voltage graph', 'LED readout bar: state, brightness, current (mA)'],
  },
  button: {
    title: 'Button + LED', objective: 'Read a digital input and mirror it on an LED.',
    concepts: ['INPUT_PULLUP enables the chip’s internal pull-up resistor, so the pin reads HIGH when nothing is connected.', 'The button connects the pin to GND, so the pin reads LOW while pressed: the logic is inverted.', 'The loop polls the button every 50 ms (a crude debounce interval).'],
    steps: ['Press Start.', 'Click and hold the button in the circuit (or switch it to latch mode in the part controls).', 'Release it.'],
    expect: ['While held, the green LED on pin 8 is on and the Serial Monitor prints "pressed" about every 50 ms.', 'On release the LED turns off.'],
    tryNext: ['Change the logic so the LED is on when the button is NOT pressed.', 'Remove the wire from the button to pin 2 and observe that the pin floats (the simulator does not treat a floating pin as low).', 'Switch the button to latch to hold it down without your mouse.'],
    watch: ['Button "closed" readout', 'GPIO D8 graph'],
  },
  dimmer: {
    title: 'Potentiometer dimmer', objective: 'Read an analog voltage and turn it into a PWM brightness.',
    concepts: ['analogRead() on an UNO returns 0–1023 for 0–5 V (10-bit ADC).', 'map(raw, 0, 1023, 0, 255) rescales it to an 8-bit PWM duty.', 'analogWrite() produces PWM: a fast on/off signal whose average voltage is duty/255 × 5 V. The LED looks dimmer because it is on for a shorter fraction of each cycle.'],
    steps: ['Press Start.', 'Turn the potentiometer knob (drag it, or use the value stepper).', 'Read "pot=… pwm=…" in the Serial Monitor.'],
    expect: ['LED brightness follows the knob smoothly; the printed pwm is roughly raw / 4.', 'The pin 9 graph shows a PWM wave whose on-time grows with the knob.'],
    tryNext: ['Replace map() with a quadratic curve for a more natural-looking dimming.', 'Set the knob to the end positions and check that pwm reaches 0 and 255.'],
    watch: ['Serial output', 'GPIO D9 graph (PWM duty)', 'LED brightness readout'],
  },
  servo: {
    title: 'Servo + potentiometer', objective: 'Steer a hobby servo to an angle chosen by a knob.',
    concepts: ['A hobby servo expects a pulse about every 20 ms; the pulse width (roughly 0.5–2.4 ms) sets the angle.', 'The Servo library generates those pulses; arm.write(angle) takes 0–180°.', 'Real servos draw large currents when moving or stalled and should have their own supply, not the board’s 5 V pin.'],
    steps: ['Press Start.', 'Turn the potentiometer.', 'Compare the servo’s "commanded" and "actual" angle in the readout bar.'],
    expect: ['The horn follows the knob from 0° to 180°; the Serial Monitor prints the angle.'],
    tryNext: ['Limit the range to 45–135° with map().', 'Use the servo’s manual angle override to force a position; it is labelled manual and the firmware command is still shown separately.'],
    watch: ['Servo commanded vs actual angle graph', 'Serial output'],
  },
  traffic: {
    title: 'Traffic light', objective: 'Sequence several outputs with timing: a simple finite-state machine written as a loop.',
    concepts: ['Each LED has its own pin and series resistor; all cathodes share ground.', 'A helper function sets all three LEDs together and waits, so the whole sequence reads like a timetable.', 'The loop is the state machine: red, red+yellow, green, yellow, repeat.'],
    steps: ['Press Start and watch the three LEDs.', 'Open the GPIO graph to see the three outputs as timing bars.'],
    expect: ['Red for 3 s, then red+yellow for 1 s, then green for 3 s, then yellow before the cycle repeats (see the sketch for the last phase).'],
    tryNext: ['Add a pedestrian button that requests a red phase.', 'Convert the delay() calls into millis()-based timing so the loop stays responsive.'],
    watch: ['GPIO D10, D11, D12 graphs'],
  },
  buzzer: {
    title: 'Buzzer melody', objective: 'Make sound with a square wave of a chosen frequency.',
    concepts: ['tone(pin, f) outputs a 50 % duty square wave at f Hz; the buzzer turns it into a note.', 'The array holds an ascending C-major scale from 262 Hz (C4) to 523 Hz (C5).', 'noTone() stops the output.'],
    steps: ['Press Start.', 'Read the buzzer frequency in the readout bar as each note plays.'],
    expect: ['Eight notes, 300 ms each, then 1 s of silence, repeating. The Serial Monitor prints each frequency.'],
    tryNext: ['Replace the scale with a tune of your own.', 'Change the note length to 150 ms.'],
    watch: ['Buzzer frequency readout and graph'],
  },
  motor: {
    title: 'Motor + transistor', objective: 'Drive a DC motor with a transistor switch under PWM speed control.',
    concepts: ['A GPIO pin supplies only ~20–40 mA, far too little for a motor, so it switches an NPN transistor which carries the motor current.', 'The 1 kΩ base resistor limits base current. PWM on the base switches the motor on and off quickly; the average voltage sets the speed.', 'A real motor circuit also needs a flyback diode across the motor to absorb the voltage spike when the current is cut (the lab 1 circuit includes one).'],
    steps: ['Press Start.', 'Watch the motor speed ramp up in 15-step increments every 200 ms, then drop to zero for 1 s.', 'Click Stop: the motor stops.'],
    expect: ['Speed rises as the duty rises; current follows the speed in the readout bar.'],
    tryNext: ['Set the motor "load %" control (an assumed model) and see speed fall and current rise.', 'Set a manual speed override to compare a forced value with the circuit-driven one: it is labelled manual.'],
    watch: ['Motor speed, voltage and current graphs', 'GPIO D5 (PWM)'],
  },
  interrupt: {
    title: 'Button interrupt', objective: 'React to an event immediately with an interrupt instead of polling.',
    concepts: ['attachInterrupt(…, FALLING) runs the handler the moment pin 2 falls, even if loop() is inside delay().', 'Variables shared with an interrupt handler must be volatile.', 'Handlers should be short: set a flag or toggle an output, never print or wait.'],
    steps: ['Press Start.', 'Click the button repeatedly.', 'Read the press count that loop() prints.'],
    expect: ['Each press toggles the LED immediately; the printed count matches your presses.'],
    tryNext: ['Press very fast and see how mechanical contact bounce would add extra edges on real hardware (the simulator button is ideal).', 'Add a minimum time between accepted presses using micros().'],
    watch: ['LED state', 'GPIO D2 and D8 graphs', 'Serial output'],
  },
  rgb: {
    title: 'RGB LED colour fade', objective: 'Mix colours with three PWM channels.',
    concepts: ['An RGB LED is three LEDs in one package. This one is common-cathode: the three anodes get PWM, the shared cathode goes to GND.', 'Each channel has its own series resistor.', 'Mixing the three intensities gives other colours (red + green looks yellow).'],
    steps: ['Press Start.', 'Watch the colour fade through the wheel.', 'Open the R/G/B readout in the readout bar.'],
    expect: ['The LED fades smoothly between colours; the three channel levels rise and fall in turn.'],
    tryNext: ['Use the per-channel manual intensity % controls to mix a colour by hand (labelled manual).', 'Add a potentiometer to choose the hue.'],
    watch: ['R / G / B readout', 'GPIO D9, D10, D11 graphs'],
  },
  seven: {
    title: '7-segment counter', objective: 'Drive a seven-segment display from a lookup table.',
    concepts: ['Each segment (A–G) is an LED on its own pin; a digit is a set of lit segments.', 'The array stores each digit as a byte; bit i says whether segment i is lit (0x3F is 0, 0x06 is 1, 0x6F is 9).', 'With one shared resistor on the common cathode, brightness changes with how many segments are lit (an 8 looks dimmer than a 1). Real designs use one resistor per segment.'],
    steps: ['Press Start.', 'Watch the display count 0 to 9.'],
    expect: ['The digit changes at a steady rate; the segment graph shows which of A–G are high.'],
    tryNext: ['Count down, or count in hexadecimal by adding A–F patterns.', 'Add a resistor per segment and compare brightness.'],
    watch: ['Lit segments readout', 'GPIO D2–D8 graphs'],
  },
  lcd: {
    title: 'LCD 16×2 display', objective: 'Show text on a character LCD with the LiquidCrystal library.',
    concepts: ['The display is driven in 4-bit mode: RS, E and D4–D7 (six pins) instead of eight data lines.', 'RW is tied to GND (write only). V0 sets contrast; tying it to GND gives maximum contrast.', 'millis() returns milliseconds since start; dividing by 1000 gives seconds.'],
    steps: ['Press Start.', 'Read the text on the display; the second line shows uptime.'],
    expect: ['The first line shows "Lohit Studio"; the second line counts seconds. The simulator shows text only if the six control pins are really wired to the right LCD pins, RW is grounded and the part is powered.'],
    tryNext: ['Move a wire to the wrong pin and see the display stay blank.', 'Print a sensor value on the first line.'],
    watch: ['LCD readout (live text)'],
  },
  esp32: {
    title: 'ESP32 sensor LED', objective: 'Use the ESP32’s 12-bit ADC with a threshold decision.',
    concepts: ['The ESP32 ADC returns 0–4095 for roughly 0–3.3 V, and logic levels are 3.3 V, not 5 V.', 'The comparison value > 2048 is about the middle of the range (≈ 1.65 V).', 'The simulator’s ADC is an ideal linear model. A real ESP32 ADC is noticeably non-linear near the ends and needs calibration.'],
    steps: ['Press Start.', 'Turn the potentiometer past the midpoint.'],
    expect: ['The LED on GPIO2 turns on above 2048; the Serial Monitor prints the ADC value every 100 ms.'],
    tryNext: ['Add hysteresis (two thresholds) to stop flicker near the limit.', 'Print volts with value × 3.3 / 4095.'],
    watch: ['ADC value in Serial output', 'GPIO D2 graph', 'Potentiometer readout'],
  },
  lab1: {
    title: 'Smart irrigation pump', objective: 'Control a pump from a soil-moisture reading with a PWM-driven MOSFET.', manifest: 1,
    concepts: ['A low-side N-MOSFET switches the pump motor; its gate is driven by a PWM pin through a resistor.', 'A flyback diode across the motor absorbs the inductive spike when the current is cut.', 'The sketch maps an ADC reading above the dry threshold (2600) to a duty cycle between 120 and 255, so a drier soil pumps harder.'],
    steps: ['Press Start.', 'Move the soil-moisture slider across the threshold.', 'Watch the pump speed and current.'],
    expect: ['Below the threshold the pump stays off. Above it the duty jumps to the mapped value and the motor speeds up.'],
    tryNext: ['Add hysteresis so the pump does not chatter near 2600.', 'Add the motor load control to see the effect on speed and current (assumed model).'],
    watch: ['ADC and PWM duty channels', 'Motor speed and current (model outputs)'],
  },
  lab2: {
    title: 'Hard real-time fault ISR', objective: 'Measure how fast an interrupt service routine responds to a fault signal.', manifest: 2,
    concepts: ['A hardware interrupt on GPIO4 runs an ISR (marked IRAM_ATTR on the ESP32) as soon as the edge arrives.', 'The ISR only records the time and sets a flag; the main loop does the slower work.', 'Latency is the time from the edge to the ISR and from the edge to the alarm LED, measured separately.'],
    steps: ['Press Start.', 'Press the fault button.', 'Read the timing the sketch prints in the Serial Monitor.'],
    expect: ['The alarm LED turns on and the sketch reports the timing it captured in the ISR (see the Serial Monitor).'],
    tryNext: ['Add a delay() in loop() and confirm the ISR latency does not change.', 'Compare the ISR latency with polling in loop().'],
    watch: ['Serial output (ISR timing)', 'GPIO 4, 18, 19 graphs'],
  },
  lab3: {
    title: 'Energy meter with non-volatile storage', objective: 'Keep a running energy total across resets using flash storage.', manifest: 3,
    concepts: ['RAM variables are lost on reset; the Preferences library stores values in flash so they survive.', 'The potentiometer stands in for load power and the sketch integrates it into energy.', 'Flash has limited write cycles, so values are saved on an event (button press), not every loop.'],
    steps: ['Press Start and let the energy accumulate.', 'Press the save button.', 'Stop and Start again (a reset).'],
    expect: ['After the reset the stored value is restored, while an unsaved counter starts again from zero.'],
    tryNext: ['Save only when the value changed by more than a set amount.', 'Use the erase-flash control to see what happens with no stored value.'],
    watch: ['Serial output', 'Flash readout'],
  },
  lab4: {
    title: 'Cold-chain node', objective: 'Sample a temperature sensor on a timer and raise an alert above a limit.', manifest: 4,
    concepts: ['A hardware timer sets a flag once per second; the main loop acts on the flag.', 'The TMP36 gives 10 mV/°C with a 0.5 V offset, so T = (volts − 0.5) × 100.', 'The alert limit is 8 °C: the boundary behaviour (exactly 8 °C) is part of the checks.'],
    steps: ['Press Start.', 'Raise the TMP36 temperature slider above 8 °C.'],
    expect: ['The alert LED turns on above 8 °C; readings print once per second.'],
    tryNext: ['Add hysteresis around 8 °C.', 'Log the BMP280 temperature next to the TMP36 and compare.'],
    watch: ['Temperature readout and graph', 'Serial output'],
  },
  lab4b: {
    title: 'I2C sensor library (BMP280 + SHT31)', objective: 'Read two I2C sensors on one bus with Adafruit-style libraries.', manifest: 4,
    concepts: ['I2C uses two shared lines (SDA, SCL); each device answers at its own address (BMP280 at 0x76, SHT31 at 0x44).', 'begin() checks that a device acknowledges its address, so a missing wire makes begin() fail, as on real hardware.'],
    steps: ['Press Start.', 'Change the sensor temperature or humidity in the part properties.', 'Unplug SDA or SCL and read the error.'],
    expect: ['Temperature, pressure and humidity print once per second; unplugging a bus wire makes begin() report a failure.'],
    tryNext: ['Change the address attribute so it no longer matches the sketch.'],
    watch: ['Serial output', 'Sensor readouts'],
  },
  lab5: {
    title: 'I2C master + slave MCU', objective: 'Talk between two microcontrollers over I2C.', manifest: 5,
    concepts: ['The ESP32 is the master and the UNO is a slave at address 0x08.', 'The master sends a command value 0–3; the slave decodes it into two LED bits.', 'The pull-up resistors on SDA and SCL make the bus work.'],
    steps: ['Press Start.', 'Type 0, 1, 2 or 3 in the Serial Monitor and send it.'],
    expect: ['The two slave LEDs show the binary command and the master reports the acknowledge status.'],
    tryNext: ['Remove a pull-up and see the bus fail.', 'Add a command that makes the slave reply with data.'],
    watch: ['Serial output', 'LED readouts'],
  },
  lab6: {
    title: 'MQTT asset tracker', objective: 'Publish sensor telemetry over Wi-Fi and MQTT and recover from a lost link.', manifest: 6,
    concepts: ['MQTT is a publish/subscribe protocol: a device publishes to a topic and a broker forwards it.', 'The sketch publishes battery ADC and uptime about every 3 s and reconnects if the link drops.', 'Wi-Fi and the broker are simulated; no real network traffic is sent.'],
    steps: ['Press Start.', 'Use the network controls to drop and restore the simulated link.', 'Send a test message to the command topic.'],
    expect: ['Telemetry appears every few seconds; the link LED follows the connection state and the sketch reconnects after loss.'],
    tryNext: ['Add a last-will message.', 'Publish only when the value changes.'],
    watch: ['MQTT message list', 'Link LED', 'Serial output'],
  },
  lab12: {
    title: 'FPGA counter → MCU bus', objective: 'Read a hardware counter over a four-bit parallel bus.', manifest: 12,
    concepts: ['A 4-bit counter counts clock pulses 0–15 and wraps; an overflow flag is high only at 15.', 'The MCU reads the four bus pins and the flag as digital inputs.', 'The counter here is a behavioural card; the VHDL core is exercised in the VHDL experiments.'],
    steps: ['Press Start.', 'Set the signal generator frequency.', 'Read the count printed by the MCU.'],
    expect: ['The count rises with the pulses, wraps from 15 to 0, and the flag goes high only at 15.'],
    tryNext: ['Change the generator frequency and watch how often the count is read.', 'Assert reset and see the count return to 0.'],
    watch: ['Counter value readout', 'GPIO 16–19 and 23 graphs'],
  },
  lab13: {
    title: 'Vibration feature extraction (RMS)', objective: 'Compute a root-mean-square feature from a window of samples.', manifest: 13,
    concepts: ['RMS summarises the energy of a signal in one number: the square root of the mean of the squares.', 'The sketch samples at about 100 Hz into a 32-sample window, normalises to −1…1 and removes the mean first (the dynamic RMS).', 'The vibration input is a synthetic signal, not a recording from a machine.'],
    steps: ['Press Start.', 'Change the vibration level and frequency steppers.'],
    expect: ['RMS grows with the level; removing the mean means a constant offset does not change the result.'],
    tryNext: ['Add a peak value next to RMS.', 'Use a window of 64 samples and compare the stability.'],
    watch: ['Serial output (mean, RMS)', 'Vibration value graph'],
  },
  lab14: {
    title: 'Quantized inference (int8)', objective: 'Run a tiny neural-network-style computation in 8-bit integer arithmetic.', manifest: 14,
    concepts: ['Quantisation maps real numbers to int8 with a scale and zero-point: q = round(x / scale) + zero.', 'Integer maths is faster and smaller than floating point on a microcontroller, at some loss of precision.', 'The host-side TFLite conversion step is not simulated; the on-device arithmetic is.'],
    steps: ['Press Start.', 'Turn the two potentiometers (the two features).'],
    expect: ['The printed score and latency change with the two inputs and match the fixed-point reference.'],
    tryNext: ['Change the scale and see the quantisation error grow.'],
    watch: ['Serial output (score, latency)'],
  },
  lab15: {
    title: 'Predictive-maintenance alarm', objective: 'Latch an alarm when a score stays high, and clear it with an acknowledge button.', manifest: 15,
    concepts: ['A single high reading is ignored; three consecutive windows with a score of at least 0.80 latch the alarm (a debounce on the decision).', 'The alarm stays on until acknowledged, so a short fault is never missed.', 'The vibration input is a synthetic signal.'],
    steps: ['Press Start.', 'Raise the vibration level until the alarm latches.', 'Lower it; the alarm holds.', 'Press the acknowledge button.'],
    expect: ['After three high windows the LED and buzzer latch on; they stay on after the vibration falls, until you acknowledge.'],
    tryNext: ['Change the streak length from 3 to 5.', 'Add a second, lower warning threshold.'],
    watch: ['Alarm LED and buzzer readouts', 'Serial output'],
  },
  rc: {
    title: 'RC charging', objective: 'See how a capacitor charges through a resistor.',
    concepts: ['The voltage rises as V(t) = Vs (1 − e^(−t/RC)); RC is the time constant.', 'After one RC the capacitor is at about 63 % of the supply, after five RC about 99 %.', 'The curve comes from a circuit solver (ngspice), not from hardware.'],
    steps: ['Choose the RC charging experiment and run it.', 'Change the resistor or capacitor value and run again.'],
    expect: ['A smooth exponential rise whose speed scales with R × C. The analytic reference line is labelled as a reference, not as simulation data.'],
    tryNext: ['Double R and check that the time to 63 % doubles.'],
    watch: ['Capacitor voltage graph with the analytic reference'],
  },
  exp07: {
    title: 'ARM data processing', objective: 'Follow ARM arithmetic instructions (MUL, MLA, SUBS) and the flags they set.', manifest: 7,
    concepts: ['ARM data-processing instructions work on registers; the "S" suffix updates the condition flags (N, Z, C, V).', 'MLA multiplies and accumulates in one instruction, the core of a dot product.', 'Instruction steps are not CPU cycles.'],
    steps: ['Choose "ARM registers" and the program for this experiment.', 'Run it and read the final register values and flags.'],
    expect: ['R4 = 76, R5 = 0 and Z = 1 after MUL/MLA/SUBS; the dynamic dot product is 125.'],
    tryNext: ['Change an input register and predict the flags before running.'],
    watch: ['Register table', 'Flags (N Z C V)'],
  },
  exp08: {
    title: 'ARM load / store addressing', objective: 'Compare the LDR/STR addressing modes.', manifest: 8,
    concepts: ['Immediate-offset, register-offset and pre/post-indexed modes compute the address differently.', 'Post-indexed addressing updates the base register after the access.', 'Unaligned accesses behave differently between ARM generations; the engines used here do not match ARM7TDMI exactly.'],
    steps: ['Choose "ARM registers" and the load/store program.', 'Run it and compare memory and registers with the expected values.'],
    expect: ['Memory and register contents equal an independent reference for each addressing mode.'],
    tryNext: ['Predict the base register after each instruction before running.'],
    watch: ['Register table', 'Memory dump'],
  },
  exp09: {
    title: 'ARM exceptions (SWI / IRQ)', objective: 'See how the processor changes mode on a software interrupt.', manifest: 9,
    concepts: ['Taking an exception switches the processor mode (for example to Supervisor), masks IRQ, saves CPSR into SPSR and uses banked registers.', 'The return address goes in the banked link register.', 'Hardware IRQ sources are not exercised here, only the software interrupt path.'],
    steps: ['Choose "ARM registers" and the exception program (needs QEMU on this computer).', 'Run it and read the mode and saved status.'],
    expect: ['SVC entry masks IRQ, SPSR equals the user CPSR, and the banked SP and LR hold the right values.'],
    tryNext: ['Follow where the return address ends up and compare it with the instruction after SWI.'],
    watch: ['Mode / CPSR / SPSR', 'Banked registers'],
  },
  exp10: {
    title: 'VHDL traffic-light FSM', objective: 'Simulate a finite-state machine written in VHDL.', manifest: 10,
    concepts: ['A synchronous FSM changes state only on a clock edge; reset forces a known state.', 'The outputs are a three-bit code: 100 red, 001 green, 010 yellow.', 'The waveform comes from a real VHDL simulator (GHDL); values like U, X, Z are shown as missing, never as 0.'],
    steps: ['Choose "Traffic light" and run it.', 'Trigger the sensor input.'],
    expect: ['Reset gives red; the sensor triggers green, then yellow, then red again, all on rising clock edges.'],
    tryNext: ['Change the state durations in the VHDL and rerun.'],
    watch: ['Waveform: clock, reset, sensor, light outputs'],
  },
  exp11: {
    title: 'LPC2148 GPIO + switches', objective: 'Read switches and drive LEDs through memory-mapped GPIO registers.', manifest: 11,
    concepts: ['On the LPC2148, GPIO pins are controlled by writing registers at fixed addresses (direction, set, clear, read).', 'The switches are active-low: pressed reads 0.', 'This is a behavioural model of the register rules, not the silicon.'],
    steps: ['Choose "ARM registers" and the LPC2148 program.', 'Change the switch inputs and run.'],
    expect: ['LEDs on P0.8–11 follow the switches on P0.0–3, with the active-low inversion.'],
    tryNext: ['Change which switch maps to which LED in the program.'],
    watch: ['GPIO register values', 'Switch and LED states'],
  },
};

/** Which Info entry belongs to what is on screen: the chosen experiment, or in the sandbox the example last loaded. */
export function infoKeyFor(exp: string, loaded: string | null, armProg?: string): string | null {
  switch (exp) {
    case 'sandbox': return loaded;
    case 'blink': return 'blink';
    case 'motor': return 'lab1';
    case 'rc': return 'rc';
    case 'traffic': return 'exp10';
    case 'counter': return 'lab12';
    case 'vibrms': return 'lab13';
    case 'vibalarm': return 'lab15';
    case 'arm': return armProg && EXPERIMENT_INFO[armProg] ? armProg : 'exp07';
    default: return null;
  }
}

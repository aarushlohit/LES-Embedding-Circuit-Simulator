# Windows GUI manual test (not yet run)

Status: NOT RUN. The Windows exe builds (`cargo build --target x86_64-pc-windows-gnu`) and its host tests pass under Wine (41/41), but the GUI has never been launched on Windows or Wine.

Needs: Windows 10/11 with the Microsoft Edge WebView2 Runtime installed. Put `lohit-studio.exe` and `WebView2Loader.dll` in one folder.

Record pass/fail for each, with a screenshot of any failure:
1. App starts and shows the Home page ("Lohit Embedded Studio", "Created by AarushLohit").
2. Home > Arduino UNO opens the Simulator with the Blink example.
3. Start: the LED glows and blinks; the Serial Monitor prints "LED on/off".
4. Drag from pin 12 to the resistor pin: a wire appears. Release on empty canvas: no wire.
5. Load "Button + LED": press and hold the button, the LED lights; release, it turns off.
6. Load "Servo + potentiometer": drag the pot knob, the servo angle follows (0 to 180).
7. Stop: state shows "stopped", servo shows "no power".
8. Projects: save a project, reopen it, export .lesproj (Windows storage backend).
9. Known gap: Duplicate / Rename / Trash are Unix-only and should show a clear "not yet available on Windows" message.

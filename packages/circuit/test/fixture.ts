export const LED_FIXTURE = `{
  "version": 1,
  "author": "AarushLohit",
  "parts": [
    {"type":"wokwi-arduino-uno","id":"uno","top":0,"left":0,"attrs":{}},
    {"type":"wokwi-led","id":"led1","top":-80,"left":250,"attrs":{"color":"red"}},
    {"type":"wokwi-resistor","id":"r1","top":-30,"left":180,"attrs":{"value":"220"}}
  ],
  "connections": [
    ["uno:13","r1:1","green",[]],
    ["r1:2","led1:A","green",[]],
    ["led1:C","uno:GND.1","black",[]]
  ]
}`;

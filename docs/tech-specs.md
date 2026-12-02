# Tech Specs

## Hardware
- Load cell (weight sensor) to detect the coin drop
- HX711 amplifier for the load cell
- LED strip inside the well (blue on coin drop)
- Buzzer in the well
- Microcontroller/board (to be decided, e.g. Arduino or ESP32) to read the sensor and drive outputs
- Miniature physical wishing well

## Software
- Web page: HTML/CSS/JavaScript with canvas or WebGL for the pond, ripples, butterflies, orbs, and constellations
- Real-time link between hardware and page (WebSocket, Server-Sent Events, or Web Serial)
- Firmware/backend to read the HX711, apply calibration, and control the LED and buzzer

## Key Parameters (to be tuned)
- Weight threshold and debounce time for coin detection
- Tare/calibration procedure
- LED colour: blue; duration: until new wish or exit

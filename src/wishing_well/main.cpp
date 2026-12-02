// Wishing well: after the webpage sends "ARM" (Make A Wish), a coin detected by
// the load cell (HX711) turns the LED strip blue. It stays blue until the page
// sends "RESET" (Make A New Wish). While not armed, the sensor is ignored so
// bumps/touches do nothing.
//
// Serial protocol (115200 baud, newline-terminated), used by the webpage via Web Serial:
//   page  -> ESP32: "ARM"    (re-tare, start listening for a coin)
//   page  -> ESP32: "RESET"  (LED off, stop listening)
//   ESP32 -> page : "READY" (idle), "ARMED" (listening), "COIN" (coin detected)
#include <Arduino.h>
#include <Adafruit_NeoPixel.h>
#include <HX711.h>

const int LED_PIN    = 13;
const int NUM_LEDS   = 30;   // change to your strip's LED count
const int BRIGHTNESS = 50;

// HX711 wiring -- CHANGE to the pins you actually used.
const int HX_DOUT_PIN = 16;  // DT
const int HX_SCK_PIN  = 4;   // SCK

// Raw-unit change from the tared baseline that counts as a coin.
// Open the serial monitor, drop a coin, and tune this to the printed delta.
const long COIN_THRESHOLD = 2000;

Adafruit_NeoPixel strip(NUM_LEDS, LED_PIN, NEO_GRB + NEO_KHZ800);
HX711 scale;

long baseline = 0;
bool coinDetected = false;
bool armed = false;

void setStrip(uint8_t r, uint8_t g, uint8_t b) {
  strip.fill(strip.Color(r, g, b));
  strip.show();
}

void tare() {
  baseline = scale.read_average(10);
}

void setup() {
  Serial.begin(115200);

  strip.begin();
  strip.setBrightness(BRIGHTNESS);
  setStrip(0, 0, 0);

  scale.begin(HX_DOUT_PIN, HX_SCK_PIN);
  while (!scale.is_ready()) delay(50);
  tare();

  Serial.println("READY");
}

void handleSerial() {
  static String line;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') {
      line.trim();
      if (line == "RESET") {
        coinDetected = false;
        armed = false;
        setStrip(0, 0, 0);
        Serial.println("READY");
      } else if (line == "ARM" && !coinDetected) {
        tare();            // ignore anything already in the well
        armed = true;
        Serial.println("ARMED");
      }
      line = "";
    } else {
      line += c;
    }
  }
}

void loop() {
  handleSerial();

  if (armed && !coinDetected && scale.is_ready()) {
    long delta = scale.read_average(3) - baseline;
    if (labs(delta) > COIN_THRESHOLD) {
      coinDetected = true;
      armed = false;
      setStrip(0, 0, 255);   // blue until RESET
      Serial.println("COIN");
    }
  }
  delay(10);
}

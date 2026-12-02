// Wishing well: after the webpage sends "ARM" (Make A Wish), a coin detected by
// the load cell (HX711) turns the LED strip blue. It stays blue until the page
// sends "RESET" (Make A New Wish). While not armed, the sensor is ignored so
// bumps/touches do nothing.
//
// Serial protocol (115200 baud, newline-terminated), used by the webpage via Web Serial:
//   page  -> ESP32: "ARM"    (re-tare, start listening for a coin)
//   page  -> ESP32: "RESET"  (LED off, stop listening)
//   ESP32 -> page : "READY" (idle), "ARMED" (listening), "COIN" (coin detected),
//                   "W,<delta>,<threshold>" (live reading while armed)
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
const long COIN_THRESHOLD = 300;
const int  CONFIRM_READS  = 2;      // consecutive over-threshold reads required
const unsigned long SETTLE_MS = 1200; // after arming, just track the resting value (button-press shake)
const float DRIFT_RATE = 0.03f;     // how fast the baseline follows slow drift (0..1 per read)

Adafruit_NeoPixel strip(NUM_LEDS, LED_PIN, NEO_GRB + NEO_KHZ800);
HX711 scale;

long baseline = 0;
bool coinDetected = false;
bool armed = false;
unsigned long armedAt = 0;
int hits = 0;

void setStrip(uint8_t r, uint8_t g, uint8_t b) {
  strip.fill(strip.Color(r, g, b));
  strip.show();
}

// Returns false (instead of hanging forever) if the HX711 isn't responding.
bool tare() {
  if (!scale.wait_ready_timeout(1500)) return false;
  baseline = scale.read_average(10);
  return true;
}

void setup() {
  Serial.begin(115200);

  strip.begin();
  strip.setBrightness(BRIGHTNESS);
  setStrip(0, 0, 0);

  scale.begin(HX_DOUT_PIN, HX_SCK_PIN);
  bool ok = tare();

  Serial.println("READY");
  if (!ok) Serial.println("ERR,HX711");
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
      } else if (line == "PING") {
        Serial.println("FW,2");   // firmware version 2 (supports ARM)
      } else if (line == "ARM") {
        coinDetected = false;   // ARM always starts a clean cycle
        setStrip(0, 0, 0);
        if (tare()) {      // ignore anything already in the well
          hits = 0;
          armedAt = millis();
          armed = true;
          Serial.println("ARMED");
        } else {
          Serial.println("ERR,HX711");
        }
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
    long reading = scale.read_average(3);
    bool settling = millis() - armedAt < SETTLE_MS;
    if (settling) baseline = reading;              // learn the resting value after the shake
    long delta = reading - baseline;
    static unsigned long lastDbg = 0;
    if (millis() - lastDbg > 250) {   // live signal for the page's tuning readout
      lastDbg = millis();
      Serial.printf("W,%ld,%ld\n", delta, COIN_THRESHOLD);
    }
    if (settling) {
      hits = 0;
    } else if (labs(delta) > COIN_THRESHOLD) {
      hits++;
    } else {
      hits = 0;
      baseline += (long)(delta * DRIFT_RATE);    // ignore slow drift, react to sudden steps
    }
    if (hits >= CONFIRM_READS) {
      coinDetected = true;
      armed = false;
      setStrip(0, 0, 255);   // blue until RESET
      Serial.println("COIN");
    }
  }
  delay(10);
}

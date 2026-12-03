// Wishing well: after the webpage sends "ARM" (Make A Wish), a coin detected by
// the load cell (HX711) turns the LED strip blue. It stays blue until the page
// sends "RESET" (Make A New Wish). While not armed, the sensor is ignored so
// bumps/touches do nothing.
//
// Serial protocol (115200 baud, newline-terminated), used by the webpage via Web Serial:
//   page  -> ESP32: "ARM"    (re-tare, start listening for a coin)
//   page  -> ESP32: "RESET"  (LED off, stop listening)
//   page  -> ESP32: "HB"     (heartbeat every 2s while page is open)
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

// Buzzer (passive buzzer / piezo on a PWM-capable pin) -- CHANGE to the pin you wired.
const int BUZZER_PIN     = 21;
const int BUZZER_CHANNEL = 0;
const int BUZZER_VOLUME  = 400;  // PWM duty out of 1023: 512 is the loudest; lower = quieter

// Soft rising chime (a gentle major arpeggio), non-blocking.
struct Note { int freq; int ms; };
const Note CHIME[] = {
  {784, 160}, {1047, 160}, {1319, 160}, {1568, 520},   // G5 C6 E6 G6
};
const int CHIME_LEN = sizeof(CHIME) / sizeof(CHIME[0]);
const int NOTE_GAP_MS = 35;      // tiny silence between notes keeps it clean
int chimeIndex = -1;             // -1 = not playing
unsigned long chimeNoteAt = 0;
bool chimeInGap = false;

Adafruit_NeoPixel strip(NUM_LEDS, LED_PIN, NEO_GRB + NEO_KHZ800);
HX711 scale;

const unsigned long LED_TIMEOUT_MS  = 30000; // auto-off after 30s if no new wish
const unsigned long HOST_TIMEOUT_MS = 5000;  // auto-off ~5s after the webpage closes

long baseline = 0;
bool coinDetected = false;
bool armed = false;
bool hostSeen = false;
unsigned long armedAt = 0;
unsigned long coinAt = 0;
unsigned long lastHostAt = 0;
int hits = 0;

void startChime() {
  chimeIndex = 0;
  chimeInGap = false;
  chimeNoteAt = millis();
  ledcWriteTone(BUZZER_CHANNEL, CHIME[0].freq);
  ledcWrite(BUZZER_CHANNEL, BUZZER_VOLUME);
}
void stopChime() {
  chimeIndex = -1;
  ledcWriteTone(BUZZER_CHANNEL, 0);
  ledcWrite(BUZZER_CHANNEL, 0);
}
void updateChime() {
  if (chimeIndex < 0) return;
  unsigned long now = millis();
  if (chimeIndex == CHIME_LEN - 1 && !chimeInGap) {   // fade the final note out smoothly
    float left = 1.0f - (float)(now - chimeNoteAt) / CHIME[chimeIndex].ms;
    if (left < 0) left = 0;
    ledcWrite(BUZZER_CHANNEL, (int)(BUZZER_VOLUME * left * left) + 4);
  }
  if (!chimeInGap && now - chimeNoteAt >= (unsigned long)CHIME[chimeIndex].ms) {
    ledcWrite(BUZZER_CHANNEL, 0);            // short silence between notes
    chimeInGap = true;
    chimeNoteAt = now;
  } else if (chimeInGap && now - chimeNoteAt >= (unsigned long)NOTE_GAP_MS) {
    chimeIndex++;
    if (chimeIndex >= CHIME_LEN) { stopChime(); return; }
    chimeInGap = false;
    chimeNoteAt = now;
    ledcWriteTone(BUZZER_CHANNEL, CHIME[chimeIndex].freq);
    ledcWrite(BUZZER_CHANNEL, BUZZER_VOLUME);
  }
}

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

  ledcSetup(BUZZER_CHANNEL, 2000, 10);
  ledcAttachPin(BUZZER_PIN, BUZZER_CHANNEL);
  stopChime();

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
      if (line.length() > 0) {
        lastHostAt = millis();
        hostSeen = true;
      }
      if (line == "RESET") {
        coinDetected = false;
        armed = false;
        setStrip(0, 0, 0);
        stopChime();
        Serial.println("READY");
      } else if (line == "HB") {
        // heartbeat: lastHostAt already updated above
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
  updateChime();

  unsigned long now = millis();
  // Auto-off if the webpage closed (no heartbeat for HOST_TIMEOUT_MS)
  if (hostSeen && (coinDetected || armed) && now - lastHostAt >= HOST_TIMEOUT_MS) {
    coinDetected = false;
    armed = false;
    hostSeen = false;
    setStrip(0, 0, 0);
    stopChime();
  }
  // Auto-off after 30s if the user hasn't clicked "Make A New Wish"
  if (coinDetected && now - coinAt >= LED_TIMEOUT_MS) {
    coinDetected = false;
    setStrip(0, 0, 0);
    stopChime();
    Serial.println("READY");
  }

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
      coinAt = millis();
      armed = false;
      setStrip(0, 0, 255);   // blue until RESET, 30s timeout, or page close
      startChime();
      Serial.println("COIN");
    }
  }
  delay(10);
}

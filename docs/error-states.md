# Error States

| State | Cause | Handling |
|---|---|---|
| Coin not detected | Coin too light, missed the cell, or threshold too high | Stay armed; allow another drop; consider a hint on screen |
| Drop without arming | Coin dropped before clicking Make A Wish | Ignore the event (or optionally prompt the user to click the button) |
| False trigger | Vibration, bumps, or sensor drift | Debounce, re-tare, and use a minimum weight threshold |
| Multiple coins | Several coins dropped quickly | Treat as one wish; ignore further events until reset |
| Sensor/HX711 unavailable | Wiring fault or no response | Show a friendly message and fall back to a manual "drop coin" button |
| Connection lost | Frontend can't reach backend | Show a reconnect message and retry automatically |
| LED/buzzer failure | Hardware fault | Continue the on-screen animation; log the error |
| Coin left in well | Weight baseline changed after reset | Re-tare on **Make A New Wish** |

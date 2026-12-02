# Backend

## Responsibilities
- Read the load cell via the HX711 amplifier and detect a weight increase indicating a coin drop.
- Trigger the LED strip (blue) and buzzer/sound on coin drop.
- Notify the frontend of coin-drop events.
- Receive "wish armed" and "reset" actions from the frontend.

## Coin Detection
- Calibrate and tare the load cell at startup and on reset.
- Treat a weight increase above a threshold (with debounce) as a coin drop.
- Only accept a drop when the system is armed (the user has clicked **Make A Wish**).

## Outputs
| Output | Behavior |
|---|---|
| LED strip | Turns blue inside the well on coin drop; stays on until a new wish or exit |
| Buzzer | Buzzes or plays a sound on coin drop |

## Events
| Event | Direction | Description |
|---|---|---|
| `wish_armed` | Frontend → Backend | User clicked Make A Wish |
| `coin_dropped` | Backend → Frontend | Weight increase detected |
| `reset` | Frontend → Backend | Make A New Wish; LED off, re-tare |

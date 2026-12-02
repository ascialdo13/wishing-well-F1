# Frontend

## Scenes
1. **Pond scene (idle):** Dreamy pond under a bright starry night sky with animated water ripples, glowing butterflies, and floating orbs/stars. A miniature wishing well (matching the physical one) sits beside the pond.
2. **Well close-up (wish mode):** After the user clicks **Make A Wish**, the view zooms/transitions closer to the well, ready for the coin drop.
3. **Wish animation:** On coin detection, water in the well ripples, a glowing orb/star rises from the pond and bursts in the sky into a constellation.
4. **Post-wish:** A **Make A New Wish** button appears.

## UI Elements
| Element | Behavior |
|---|---|
| Make A Wish button | Beside the well; arms the system and triggers the close-up transition |
| Make A New Wish button | Appears after the wish animation; resets the scene and the LED |

## Animations
- Water ripples (ambient, plus a stronger ripple on coin drop)
- Glowing butterflies and drifting orbs/stars (ambient)
- Rising orb → burst → constellation formation

## Hardware Communication
The page receives coin-drop events from the backend (e.g. via WebSocket or Server-Sent Events) and sends button actions (wish armed, reset).

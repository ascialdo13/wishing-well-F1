# Acceptance Checks

- [ ] The page opens with the starry pond, animated ripples, glowing butterflies, orbs/stars, and the wishing well beside it.
- [ ] Clicking **Make A Wish** transitions the view closer to the well.
- [ ] Dropping a real coin is detected by the load cell via the HX711.
- [ ] On coin drop, the on-screen well water ripples.
- [ ] A glowing orb/star rises from the pond and bursts into a constellation.
- [ ] The LED strip inside the well turns blue on coin drop and stays on until a new wish or exit.
- [ ] The buzzer sounds when the coin is dropped.
- [ ] **Make A New Wish** appears after the animation.
- [ ] Clicking **Make A New Wish** resets the scene and LED and re-tares the sensor.
- [ ] Coin drops before clicking Make A Wish do not trigger the wish.
- [ ] Error states (see [error-states.md](error-states.md)) are handled gracefully.

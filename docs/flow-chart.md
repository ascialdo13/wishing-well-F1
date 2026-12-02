# Flow Chart

```mermaid
flowchart TD
    A[Pond scene loads] --> B[User clicks Make A Wish]
    B --> C[Screen zooms to well; system armed]
    C --> D[User drops coin]
    D --> E{Load cell detects weight increase?}
    E -- No --> D
    E -- Yes --> F[LED turns blue + buzzer sounds]
    F --> G[Water ripples on screen]
    G --> H[Orb rises and bursts into constellation]
    H --> I[Make A New Wish button appears]
    I --> J{User action}
    J -- New wish --> K[LED off, re-tare, reset scene]
    K --> A
    J -- Exit --> L[LED off, end]
```

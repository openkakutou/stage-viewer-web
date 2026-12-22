---
status: done
depends_on: []
---
# The preview places the layers with the stage library

## Description
The preview works out each layer's place itself (src/viewer/background-composition.ts), with a rule that ignores `hires`, the parallax slope, `zoomdelta`, the frames' offsets and the zoom. stage v0.28.0 gives the place of every layer for a camera (`placeBGElements`), checked against Ikemen GO's pictures on the 26 real stages without a 3D model (stage#040).
🔒 MUST: MUGEN 1.0/1.1 and Ikemen GO, verified against Ikemen GO (roadmap decision 038).

## Acceptance Criteria
- [x] No placement rule is left in TypeScript; panning the preview moves the camera given to the library
- [x] The game window shows what the game's camera shows, on JB Jungle, XX'GARAGE'XX, Otherworldly Forest, Training and Dengeki_Subway, next to Ikemen GO's pictures

## Result
The `stage` library places every layer; TypeScript only chooses the camera (src/viewer/background-camera.ts). The game window shows the game's framing on the five stages, compared by eye with Ikemen GO's pictures. The overview covers the width the game's camera can reach, with the ground at the bottom; the sky of a very tall stage is cut (Church Beach most). One rule is still copied, `aspectCorrection`, to know where the ground is. Speed: stage#046.

---
date: 2026-12-22
status: accepted
---
# 3D stages are drawn as the game draws them
**Context:** the preview lit every model and looked at it with an orbiting camera (decision 005). The 3D stages of the real collection have no light, which Ikemen GO draws unlit (src/model.go:2338 @ 54d4148a): they came out black, and framed as no player sees them.
**Decision:** a model with neither light nor environment is drawn with a port of Ikemen GO's unlit shader; the view is the game's camera (a port of game's `stagecamera.go`), dragged within the camera bounds, with the overview and the game window of the 2D stages; the node animations play as in Ikemen GO. A model with lights stays lit.
**Reason:** the preview is there to show what the game shows.
**Rejected alternatives:** adding a default light (other colours than the game's); keeping the orbit camera as a second view (nobody asked for it, and it shows the back of sets made to be seen from the front).
**Known limits:** the shader is copied from the game's Go code, by hand: a change there must be made here too.

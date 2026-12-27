# Jaadu Haath (जादू हाथ)

**A universe that moves when your hands do.**

Jaadu Haath means "magic hands" in Hindi. Your webcam sees your hands, and thousands of glowing particles follow them.
There is nothing to install and no controller to hold.

**▶ Try it live: https://psyzen61-cloud.github.io/jaadu-haath/**

## How to use

1. Open the link on a laptop or computer.
2. Click **Use my hands** and allow the camera.
3. Hold your hand in front of the camera and try these:

| Do this | See this |
|---|---|
| 🤏 Pinch and hold, then let go | A star is born |
| ✊ Make a fist | A black hole pulls everything in |
| 🖐 Open your palm | A supernova explodes |
| 🙌 Move two hands apart | The galaxy stretches |

**Try this first:** make a fist, wait three seconds, then open your hand.

No camera? Choose **Use mouse or touch**. The same guide is inside the app under **How to use**, in English and Hindi.

## What can you do with it?

- **Make reels:** press Record for a 10-second video with sound. Your face is not in it.
- **Light up an event:** put it on a big screen and let visitors play.
- **Play:** switch between Galaxy, Fire and Ocean.
- **Learn and build:** the code is here to explore.

## Is my camera private?

Yes. The video is processed on your own device and is never uploaded.

---

# For developers

```bash
npm install
npm run dev      # open http://localhost:5173
npm run build    # static site in dist/, host it on any HTTPS server
npm test         # gesture recognition tests
```

The first run copies MediaPipe's runtime and downloads its hand model (about 8 MB) into `public/mediapipe`.
After that the app loads nothing from other servers. Browsers allow the camera only on HTTPS or `localhost`.

## All controls

| Effect | Hand | Mouse | Touch |
|---|---|---|---|
| Star | Pinch, hold to grow, let go | Hold with Star selected | Same |
| Black hole | Fist | Hold with Black hole selected, or right button | Hold with Black hole selected |
| Supernova | Open palm (bigger straight from a fist) | Click with Supernova selected, or Space | Tap with Supernova selected |
| Stretch | Two hands, pull or turn | Drag with Stretch selected, or wheel | Two fingers |

Keys: `1`–`4` effect, `Space` supernova, `T` theme, `R` record, `M` sound, `F` full screen, `H` hide controls.

Add `?debug` for frame rate, particle count and tracking time. `?q=320` sets the grid to 320 × 320 (102,400 particles);
160 to 512 is allowed. `?delegate=cpu` forces CPU hand tracking.

## Where things are

- `src/gl/simulation.glsl.ts`: particle physics and the three resting shapes. A new theme is one function here plus an entry in `src/core/themes.ts`.
- `src/gl/Engine.tsx`: frame loop (simulate, draw, trails, bloom, lens and tone mapping) and automatic quality.
- `src/core/director.ts`: turns gestures into stars, black holes, supernovas and stretching.
- `src/input/`: MediaPipe worker, gesture classifier, mouse and touch.
- `src/audio/sound.ts`: music player and live gesture sounds. `scripts/music.py`: composes the three tracks in `public/music`. `src/core/recorder.ts`: 10-second capture.

## Performance

- **Opening:** the title is plain HTML and paints before any script. The 3D code loads next, then the hand tracker while the title is on screen. The tracker is kept in the browser's cache store, so a second visit does not download it again.
- **Drawing:** 65,536 particles on desktop, 25,600 on phones and machines with four cores or fewer. Resolution starts within a pixel budget. If frames still run late, interface blur goes first, then resolution, then particles, never below 25,600. Quality is locked while recording.
- **Response:** tracking runs in a worker on the newest camera frame only, and the picture runs slightly ahead of the last sample to hide the camera's delay.

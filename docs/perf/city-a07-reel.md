# PG1 City on a Galaxy A07 profile: the reel look, before and after

The live City given the final reel's look (windows, building shapes, streets, drones, aircraft, camera, grade). Measured the same way as `city-a07.md`: `scripts/city-measure.mjs` on the A07 profile (360 × 800 CSS px at DPR 2, touch, `deviceMemory` 4, an Android Chrome user agent, `?debug=1`), Dublin night (23:30) or day (12:30), rain or clear from the fixture feed, each tier chosen by hand, 10 frames each. Before: `main` at 2f7557e. After: this branch. Raw rows: `city-a07-reel-before.json`, `city-a07-reel-after.json`.

**What the numbers mean:** draw calls and triangles are exact (the same on any GPU). The milliseconds come from SwiftShader (3D drawn on the CPU on a 4-core cloud machine): they compare costs, they are not A07 frame times, and a single run varies by roughly ±10–15%.

| Condition | Tier | Draw calls (before → after) | Triangles | ms/frame in SwiftShader | Render scale | Pixel ratio |
|---|---|---|---|---|---|---|
| night, rain | Low | 133 → **124** | 130k → **123k** | 61 → 58 | 1 | 1 |
| night, rain | Medium | 144 → **137** | 238k → **253k** | 236 → 227 | 1 | 2 |
| night, rain | High | 631 → **583** | 3514k → **3622k** | 987 → 889 | 1 | 2 |
| night, rain | Cinematic | 306 → **262** | 1141k → **1268k** | 914 → 756 | 1 | 2 |
| night, clear | Low | 129 → **120** | 124k → **118k** | 75 → 57 | 1 | 1 |
| night, clear | Medium | 138 → **131** | 230k → **245k** | 240 → 223 | 1 | 2 |
| night, clear | High | 624 → **575** | 3433k → **3541k** | 950 → 885 | 1 | 2 |
| night, clear | Cinematic | 300 → **255** | 1113k → **1241k** | 855 → 890 | 1 | 2 |
| day, clear | Low | 125 → **116** | 124k → **117k** | 64 → 50 | 1 | 1 |
| day, clear | Medium | 134 → **127** | 230k → **245k** | 172 → 166 | 1 | 2 |
| day, clear | High | 615 → **567** | 3423k → **3531k** | 918 → 886 | 1 | 2 |
| day, clear | Cinematic | 294 → **249** | 1108k → **1236k** | 637 → 680 | 1 | 2 |

## The phone tiers (Low and Medium, the A07's own)

- **Draw calls are lower on every tier** (Medium 144 → 137 at night in rain). The drones lost their underglow, glow bubble and trail meshes, and the lane paint is one merged mesh instead of an instanced one.
- **Triangles:** Low is lower (130k → 123k). Medium is up about 15k (+6%): the far traffic (one instanced mesh, cars moved in its vertex shader, no CPU work per frame; on a phone no cabins, gaps 1.4×, out to 1 km) and the denser lane paint. Low has no far traffic.
- **Frame time** in SwiftShader is the same or lower on Low and Medium in every condition.
- **Render scale and pixel ratio:** unchanged. Medium draws at pixel ratio 2 on the 2× screen (scale 1.0); the phone floor stays 0.8 (`PHONE_MIN_SCALE`, tested in `tests/kingdom-reel-look.test.mjs`).
- **What a phone does not get** (behind the existing tiers and the coarse-pointer check): interior mapping in the windows (phones keep flat lit windows), puddles with two noise octaves (a phone gets a one-octave roughness variation), film grain and colour fringing, cabins on the far traffic. Bloom stays where it was (High and Cinematic only).

## Desktop

High and Cinematic draw about 45 fewer draw calls and about 110–130k more triangles (far traffic out to 1.6 km and lane paint out to 1.6 km). The window shader is heavier on a computer (interior mapping); measured frame times stayed within run-to-run noise.

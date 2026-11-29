# Eye realism — posterior segment (fundus + red reflex)

Phase 1 research brief. Scope: `src/render/fundus/**`, `src/minigames/ophthalmoscopy/Reflex.tsx`,
`DiscPreview.tsx`. The anterior segment is covered in a separate brief.

**Method.** All 19 gallery presets (`?sandbox=page/render-fundus&preset=<id>`, seed 7) were captured, plus
zoomed shots of the normal disc and macula, and of NPDR, HTN, PRP and macular hole, with red-free and
ophthalmoscope modes. These were compared with about 26 real photographs from the University of Iowa
EyeRounds atlas (cited per row). Rows marked *(knowledge)* had no photo checked. Colours marked *measured*
were sampled from the reference JPEGs (5×5–60×60 px averages).

> **Rules for builders**
> * The public API must not change: `FundusMap`, `paintFundus`, `fundusMap`, lesion positions/radii and hit-testing
>   (`FundusMark`, `isDetachedAt`, zones). Change only *how things are painted*, not where they are.
> * Panning and zooming must stay smooth. `FundusView` already paints a world texture once and then repaints
>   "sharp" when the view settles. Every new expensive layer (noise, NFL striations, choroidal pattern,
>   lesion sprites) must be cached offscreen per `seed|tone|eye`, like `mottle()` / `choroidLayer()`.
>   Do not add per-frame `getImageData` or per-frame `filter: blur()` over big areas.
> * Only the instrument view is a dark photograph. The UI around it stays bright "Clinic Glass".
> * Copy and comments must never call the player or colleagues "Doctor" / "Dr.". Optometrists are not doctors.
> * Reference photos are for looking only. Never copy them into the repo; cite the page URL.

---

## 1. Base normal fundus — departures from real photographs (ranked by impact)

The base matters most because every case inherits it. Real reference: adult normal on
https://eyerounds.org/atlas/pages/normal-fundus-child/index.htm (child and adult images); dark fundus:
https://eyerounds.org/atlas/pages/Dominant-optic-atrophy.htm; tessellated: image 1 at
https://eyerounds.org/atlas/pages/rhegmatogenous-ret-detach-macula-off.htm.

### 1.1 Background colour, saturation and radial fall-off — *high impact, low effort*
* **Real:** a strongly saturated orange-red with almost no blue. The posterior pole is lighter and yellower, and the
  periphery is much darker. Measured on an adult normal: posterior pole `#b75818`, mid-periphery `#6a1e07`
  (about 45 % luminance drop). Measured on a pigmented eye: pole `#7a2314`, periphery `#611a13`. Measured on an older
  yellowish-camera image: `#b45f04`. There is a yellow glow over the arcades and around the disc, which comes from NFL reflectance.
* **Ours:** pole `#c25834`, periphery `#ab4520` (*measured*). The blue channel is too high, so the image is greyer and
  "painted", and the periphery is only 12 % darker, so the field looks flat. The `dark` tone (`#be6234 / #94411d`) is
  hardly darker than `medium`, so a dark fundus reads as "medium with a filter".
* **Fix (`TONES` in `paint.ts`):** keep the radial gradient but give it a stronger fall-off, and add a second, elliptical
  "pole glow" centred between the disc and fovea.
  * light: `c #e48a3c, m #c4581c, e #7a2608`
  * medium: `c #cf6a22, m #b04c14, e #5e1806`
  * dark: `c #9a3a1a, m #7a2814, e #3e1008`, plus a 6–10 % `rgba(120,140,150,·)` "slate sheen" in `soft-light` mode
    (pigmented fundi look grey-brown and glossy)
  * tigroid: as light, with the choroid layer at full strength
  * Pole glow: `radialGradient` r ≈ 6 mm, `rgba(255,190,90,0.10)` in `screen` mode.
  * Keep blue ≤ 0x20 in every stop.

### 1.2 Texture: blotchy clouds instead of fine granularity — *high impact, low effort*
* **Real:** a fine, even RPE stipple (grain about 20–60 µm) over a smooth base. Very low-frequency variation is
  slight. In light or myopic eyes the choroidal vessel pattern shows through as orange ribbons with darker gaps.
* **Ours:** `mottle()` is a 192 px fbm tile (scale /6) stretched over the whole 16 mm field in `soft-light` at 0.32.
  That gives 0.3–1 mm "clouds" that look like marbled paper. On zoom it turns to blur, so there is no texture at
  all at 4–7× (see the macula zoom). On top of that, the screen-space `grainPattern` does not scale with the world.
* **Fix:** cut the fbm cloud alpha to about 0.10. Add a world-space **detail tile**: a 256 px tileable noise of
  1–2 px features, made once per seed and drawn with `ctx.createPattern(tile,'repeat')`, using
  `pattern.setTransform(new DOMMatrix().scale(k))` so that one texel ≈ 25 µm. Draw it in `overlay` at 0.12.
  It stays sharp at any zoom for the cost of one pattern fill. Keep the world texture at 2048 px or more.

### 1.3 Optic disc — *high impact, medium effort* (also drives `DiscPreview` at zoom 7.5)
* **Real** (normal adult, *measured*): the rim is orange-yellow `#eda360` and only a little brighter than the fundus.
  The cup is warm yellow-white, up to `#ffd191`, and sits slightly temporal. The cup has a soft sloping edge on the nasal side
  and a steeper edge temporally. Central vessels emerge nasal to the cup centre and **bend at the cup edge** as
  they climb onto the rim. The margin is crisp, sometimes with a thin white scleral ring and a grey-brown pigment crescent temporally.
  There is **no glow outside the margin**. Disc haemorrhage reference: https://eyerounds.org/atlas/pages/Optic-Disc-Hemorrhage-in-NTG.htm.
* **Ours:** a cream-pink disc (`#f6b48a` rim, `#fff0d4` cup; whole-disc average `#f8d0ab`) inside a **0.22 × radius glow**
  (`og` gradient). The disc looks overexposed and lit from within. At zoom it shows **radial white spokes like a
  sunburst** (70 rim striations at α 0.14, plus 90 outside the disc), and a bright white "Elschnig" ring. The normal
  disc reads as pale at a glance, which weakens the `pale` / `pale-sectoral` teaching contrast.
* **Fix:**
  * Delete the outer glow for sharp margins.
  * Rim: `#e8955a → #d97a42` at the edge.
  * Cup: `#fbd894` centre → `#f2b86e` wall.
  * Pale disc: rim `#f0d2a8`, cup `#fff3dc`. Keep the pale disc clearly lighter than the normal one.
  * Replace the radial spokes with 3–4 faint rim capillary specks per 0.1 DD (`rgba(200,70,40,0.15)`, 1 px).
  * Scleral ring: α ≤ 0.25 and only over 30–60 % of the circumference.
  * Add a small dark shadow crescent (`rgba(90,30,10,0.25)`, 0.03 DD wide) on the temporal inner cup wall.
  * Vessel bend at the cup edge: the vessel generator already routes `throughCup`. Draw the in-cup segment at
    55 % opacity and 80 % width so it looks deeper; `paintCupVeil` does part of this.

### 1.4 Retinal vessels — *high impact, medium effort*
* **Real:** arteries are bright orange-red (≈ `#c8321e`) with a thin, bright central light reflex about ¼–⅓ of the
  column wide. Veins are darker brick-maroon (≈ `#7e1a0c`, cores down to `#4a0000` *measured*) and about 1.5× wider, with a
  dimmer, narrower reflex. Edges are soft, with no outline. Branching is dichotomous, 5–6 orders deep, with branch angles of
  45–75°. Many fine branches converge radially on the fovea and stop at a 0.5 mm avascular zone. The course
  is gently undulating with no kinks.
* **Ours:** too few branches (about half the terminal density of the adult reference). Veins are **purple**
  (`rgba(112,20,36)` has too much blue). Bodies have a darker under-stroke (`1.45×` halo), so they look outlined or
  illustrated. The central reflex (α 0.16 for veins, 0.42 for arteries) is invisible at 1× and faint at zoom. Polyline kinks show at
  branch points.
* **Fix (`paint-vessels.ts`, `vessels.ts`):**
  * Vein body `rgba(122,24,12,f)`, core `rgba(92,10,6,0.95)`. Artery body `rgba(196,52,30,f)`.
  * Shrink the halo to 1.15× width at α 0.10, a blur rather than an outline.
  * Reflex: artery 0.28 × width, `rgba(255,200,170,0.55)`; vein 0.18 ×, `rgba(240,150,130,0.25)`. Draw it only where
    width ≥ 1.5 px on screen, otherwise it aliases.
  * Add one more generation of small branches (w < 0.035 mm) from the arcades toward the fovea, and from nasal vessels.
  * Smooth branch joins with a short Catmull segment that starts 0.1 mm before the fork.

### 1.5 Nerve-fibre-layer sheen — *high impact, medium effort*
* **Real:** fine bright striations are densest at the superior and inferior arcades within about 2 DD of the disc (the "bow-tie"
  NFL thickness). They follow the **arcuate** fibre path around the fovea and meet at the horizontal raphe temporally.
  Fibres from the nasal side run straight into the disc. Young eyes show a glossy patchy ILM reflex along the
  arcades and a ring around the macula (child photo). With age it fades to a dull texture.
* **Ours:** one blurred 1.1 mm stroke along the main arteries, plus 90 random **radial** lines around the disc.
  Neither follows real fibre anatomy.
* **Fix:** build a cached striation layer (once per seed, about 1024 px).
  * Sample the arcuate field. For a point at polar angle θ from the disc, fibres follow the standard
    Jansonius-style arcs: `y = y0 + c·(x)^2` toward the fovea. In practice, draw about 600 thin (0.6–1 px) curves, from the disc margin
    toward the temporal side, that bow around the fovea and end at the raphe.
  * Alpha `rgba(255,236,200,0.05–0.09)`, highest at ±(60–100)° from the horizontal, and near 0 in the papillomacular sector.
  * Add a separate, optional "young" ILM sheen: soft white blotches at α 0.06 along the arcades, plus a faint macular ring
    when age < 30.
  * The same layer gives red-free its signature look (see §2) and lets flame haemorrhages and NFL defects use the same flow field.

### 1.6 Macula and fovea — *medium impact, low effort*
* **Real:** a darker, **deeper red**, not browner, zone about 5 mm across, with a deeper foveal centre about 1.5 mm across.
  *Measured* fovea `#8e0f02` against pole `#b75818`. The foveal reflex is a pin-point, a few µm.
* **Ours:** a brown overlay (`rgba(70,12,4,0.5)`, *measured* `#8a432a`) that reads muddy. A 0.035-α ellipse ring
  shows up as a hard concentric step at zoom, and gradient banding is visible at 4×.
* **Fix:** use `multiply` with `rgba(160,40,20,0.45)` at the centre falling to 0 at 2.5 mm, then a second multiply,
  `rgba(130,20,10,0.35)`, to 0.75 mm. Drop the ring for age > 35. Dither: draw the detail tile (§1.2) after the macula so the gradients do not band.
  Keep the reflex at ≤ 2 screen px at 1× and ≤ 0.05 mm at zoom.

### 1.7 Choroid, tessellation and tigroid — *medium impact, medium effort*
* **Real:** in light or myopic eyes there is an interlacing network of flat orange-red ribbons, 0.1–0.3 DD wide, with dark brown
  intervascular islands. It is most visible in the periphery and around the disc, and usually hidden at the macula.
  The ribbons converge toward the four vortex ampullae near the equator.
* **Ours (tigroid):** broad, blurred **dark streaks** that look like brush smears, and the dark islands are missing. Normal tones are fine.
* **Fix:** paint the ribbons as light (`rgba(220,110,50,0.55)`) on an interstitial dark layer (`rgba(70,22,8,0.55)`),
  not dark on light. Use 0.15–0.35 mm widths, a smaller blur (≤ 0.05 mm), and some Y-junctions (anastomoses).
  Fade them out within 1.5 mm of the fovea. The cache already exists (`choroidLayer`).

### 1.8 Vignette and aperture — *low impact, low effort*
* **Real:** a black surround and a sharp circular field stop. Brightness falls off in the last 10 % of the radius,
  sometimes with a thin orange or yellow flare crescent at one edge.
* **Ours:** fine at 1×. However, the vignette is applied relative to the canvas at **every zoom**, so 5× views get a dark rim,
  and the world texture (`frame:false`) bakes a vignette into the world edges. When the sharp repaint arrives, the tone shifts.
* **Fix:** paint the vignette only in the final composite, never into the world texture. Scale its strength by `1/zoom`
  (it fades to 0 by 3×) unless the camera frame is shown.

---

## 2. View modes

| Mode | Real | Ours now | Do |
|---|---|---|---|
| **Colour photo** (gallery, results card) | 45–50° field, flash-lit, saturated orange-red, black surround, strong fall-off | Field 16 mm ≈ 55°, which is fine. Flat and greyish (see §1) | §1 changes |
| **Direct ophthalmoscope** (`lensView`) | About 5–10° field (≈ 1–2 DD), 15× magnification. Warm halogen light, more yellow-orange and less saturated than flash. Bright centre falling off at the edge of the light spot. One corneal or lens glare at the rim. Detail blurs if the focus dial is off | Lens radius 0.3 at zoom 2.6 ≈ 3.7 mm (≈ 2 DD), which is at the generous end but acceptable. Soft falloff and a glare arc: good. At this magnification the background has **no texture** (§1.2) | Detail tile; add a warm tint `rgba(255,210,150,0.08)` in `soft-light` inside the spot; optional 0.5–1 px blur when defocused |
| **Red-free** | Green-channel image: grey or green-grey, high contrast. Vessels and **all blood near-black**. Exudates, drusen and CWS bright. **NFL striations very visible** and NFL defects show as dark wedges. Choroidal detail almost gone. Macula dark *(knowledge)* | A luminosity-based composite (`saturation` → `multiply` → `color-dodge` → `color #4d9a6a`). Red keeps about 30 % weight, so blood is only mid-dark. The fbm clouds become **more** visible. The disc still glows | Compute it from the cached world texture **once**: `v = 0.05R + 0.9G + 0.05B`, stretch contrast (black point ≈ 8 %, γ 0.85), then tint `rgb(v·0.82, v, v·0.86)`. Cache it as a second texture keyed `redFree`. Lower the choroid and fbm contributions before conversion |
| **Red reflex** (`Reflex.tsx`) | At arm's length both pupils glow evenly orange-red in fair fundi, and darker red-brown or dull in pigmented ones. It fills the pupil to the iris margin with only a slightly brighter centre. There is **one** small corneal light reflex per eye, at the same spot in both (Brückner). The iris is dark. Leukocoria: a white or yellow-white reflex, often partial or eccentric. Refractive error gives a brighter crescent at one pupil edge *(knowledge)* | Off-centre radial glow, dark at the edge (`#8e1810` + 5 px black stroke). A **red halo spills onto the iris** (`halo` gradient r 92 at α 0.55). There are **two** specular highlights (an ellipse 7×5 plus a dot). The colour is fixed, not linked to `fundusTone` | Remove the halo; it is not physically possible. Use a near-flat gradient, centre → 90 % same hue, with a 1–1.5 px darker rim only. Keep one highlight (r ≈ 2.5 % of the iris diameter) at the same position in both eyes. Normal colour by tone: light `#f08a3c→#d0581e`, medium `#d86428→#a83c14`, dark `#9a3a1e→#6a2410`. Leukocoria `#f4ecd8→#d8cbb0`, optionally as a crescent |

---

## 3. Findings table

Verdicts: **good** · **needs work** · **wrong** · **not drawn**. DD = disc diameter ≈ 1.8 mm. "Deep" means painted under the
retinal vessels (`DEEP` set); the layer order is correct for every type listed there.

| Sign | Real appearance | Ours | Fix | Reference |
|---|---|---|---|---|
| Glaucomatous cupping | Large, vertically oval, warm yellow-white cup. Rim thinnest inferiorly or superiorly (notch), so ISNT fails. Vessels bayonet over the cup edge and the circumlinear vessel is bared. Lamina pores grey, dot or slit-like | Cup shape and lamina good. Cup colour too cream and flat. Bayonet vessels draw **knots / self-loops** at the cup edge. A dark smudge at the cup centre | Cup colours per §1.3; clamp the vessel bend to one sharp S-turn (no loop); remove the centre smudge (it is the `st` vessel-stem gradient, r 0.16 mm α 0.55, so halve it) | https://eyerounds.org/atlas/pages/inf-notch-NFL-defect-HVF.htm |
| Disc (Drance) haemorrhage | Small splinter, radial, on the rim or margin, usually inferotemporal, dark red with feathered ends | good (site and shape); a bit too saturated and sharp | Core `#8a1a10`, feather both ends, α ramp | https://eyerounds.org/atlas/pages/Optic-Disc-Hemorrhage-in-NTG.htm |
| Disc pallor (diffuse / temporal) | Chalky white-yellow rim, vessels attenuated over the disc, sharp margin; temporal-sector pallor in DOA | Pale palette exists, but the *normal* disc is already near-pale (§1.3) | Fix the normal disc first; pale rim `#f0d2a8` | https://eyerounds.org/atlas/pages/Dominant-optic-atrophy.htm |
| Disc swelling / papilloedema | Elevated, hyperaemic, margin fully obscured, vessel segments **hidden** where they cross the margin. Peripapillary flames radiate outward. CWS at the margin. Paton folds are **concentric** arcs temporally | Hazy pink glow; **radial white spokes** (sunburst); flames drawn *inside* the rim; margin still visible; vessels not obscured | Replace the spokes with radially smeared NFL opacity (`rgba(235,190,160,0.5)`, 0.3–0.6 DD outside the margin); put flames *at or outside* the margin, oriented radially; draw the oedema veil over the vessels for 0.15 DD across the margin (α 0.7); keep Paton arcs | https://eyerounds.org/atlas/pages/Papilledema/index.htm |
| Microaneurysm | Tiny sharp red dots, 25–100 µm, posterior pole, deep | good | — | https://eyerounds.org/atlas/pages/IRMA/index.htm |
| Dot-blot haemorrhage | Dots are round and slightly soft. **Blots are irregular**, 0.1–0.3 DD, dark red `#7a1810`, soft edge, deep | **Perfect circles**, glossy, uniform; too dark and maroon | `blob()` with 0.3 jitter for blots; radial gradient core α 0.9 → edge 0 over 25 % of the radius; mix sizes (log-normal) | https://eyerounds.org/atlas/pages/proliferative-diabetic-retinopathy/index.htm |
| Flame haemorrhage | Splinter or feather shape, 0.2–1 DD long, follows the **NFL direction** (radial near the disc, arcuate in the arcades), brighter red `#a8201a`, feathered ends, superficial (over vessels) | Leaf or spindle shapes with a crisp outline and internal "veins"; orientation partly random; too saturated | Orient along the §1.5 flow field; 3–6 parallel thin strokes with tapering α instead of one filled leaf; no outline | https://eyerounds.org/atlas/pages/malignant-hypertension.htm |
| Cotton-wool spot | Greyish- or creamy-white `#e8dcc8`, fluffy feathered edge, 0.2–0.5 DD, along the arcades or peripapillary, superficial, can hide vessels | Small bright-white "cloud clusters"; too white, too small | Bigger single patches (0.25–0.4 DD) with an fbm-masked edge; colour `rgba(236,224,204,0.85)`; slight grey core | https://eyerounds.org/atlas/pages/malignant-hypertension.htm |
| Hard exudate | Waxy yellow `#f2d27a`–`#e8c060`, sharp-edged **irregular plaques** and clumps, circinate ring around leakage, deep (outer plexiform) | Lemon-yellow round **beads** with highlights and dark halos | Irregular clumps (2–8 merged blobs), no specular dot, no dark halo; ring made of clumps plus a sparse scatter | https://eyerounds.org/atlas/pages/hypertensive-retinopathy.html |
| Venous beading | Sausage-like alternating dilation and constriction of a vein segment | Not visible at 1× (very subtle); not verified at zoom | Calibre modulation ±35 % with period 2–3 vessel widths over a 1–2 DD segment | *(knowledge)* |
| IRMA | Fine, tortuous, **intraretinal** red vessels near CWS or non-perfused retina, linking arterioles to venules, **not** crossing over large vessels | **Dark-purple free-floating squiggles**, unconnected, crossing over large vessels | Paint under the main vessels (add to `DEEP`), colour `rgba(170,40,30,0.8)`, start and end each on an existing small vessel | https://eyerounds.org/atlas/pages/IRMA/index.htm |
| NVD / NVE | Fine lacy wheel-spoke vessel net on or near the disc or along veins, often with grey fibrous tissue; superficial | needs work: the fan of thin red lines is reasonable | Add loops (arcades of fronds) and a faint grey-white fibrous veil `rgba(220,210,200,0.25)` | https://eyerounds.org/atlas/pages/proliferative-diabetic-retinopathy/index.htm |
| Preretinal ("boat") haemorrhage | Flat upper fluid level, rounded bottom, bright red, obscures vessels; sometimes a pale plasma layer on top | good shape; too maroon, flat fill, perfectly geometric | Bright `#b01e14` with a vertical gradient; a slightly wavy top line; a 10 % pale band at the top | *(knowledge)* |
| PRP laser scars | Rows about 1 burn-width apart, 200–500 µm, **varied**: old ones are pigmented (black-brown clumps) with yellow-white atrophic rims; they spare the macula inside the arcades and **avoid major vessels** | Identical beige "bagel / rivet" discs with a dark rim and centre dot; some sit **directly under arcade vessels** | Per scar: random roundness, 0.6–1.2× size, pigment ratio 0–1 (`#3a2416` clumps on an atrophic `#e8d0a0` base); reject positions within 1.5 burn radii of depth-0/1 vessels (painting only; marks unchanged) | https://eyerounds.org/atlas/pages/traction-RD.htm |
| AV nicking | Vein tapers or is hidden on both sides of an arterial crossing | Present (crossings detected); subtle | Widen the hidden gap to 1.5× artery width with tapered vein ends | *(knowledge)* |
| Copper / silver wiring | Artery still a red column, but the **light reflex** widens to about ½–⅔ of the column and turns copper `#e09a50` | **Arteries read as thin yellow threads** detached from any red body | Keep the body opaque `rgba(185,70,35,1)` and draw the reflex *inside* it at 0.55 × width (never wider than the body) | https://eyerounds.org/atlas/pages/hypertensive-retinopathy.html |
| Macular star | Radial streaks of exudate in Henle's layer, often **more complete nasally**, sparing the very centre | 360° firework of round dots with a dark dot at the fovea | Streak-shaped clumps (elongated 3:1 along the radius), weighted 70 % nasal, clear 0.15 mm centre | https://eyerounds.org/atlas/pages/hypertensive-retinopathy.html |
| Drusen (small / large) | Yellow `#e8c060`, clustered at the macula; large ones soft-edged and often confluent, 63–250 µm+, deep | Too few and too scattered; tiny dots | Cluster within 1.5 mm of the fovea (painting density only); soft gradient edges; let large drusen merge | https://eyerounds.org/atlas/pages/AMD.htm |
| Geographic atrophy | Sharply demarcated **round or scalloped** pale area with large **choroidal vessels visible** through it; parafoveal, multifocal | **Faceted pale polygon** (crystal facets) | Smooth scalloped outline (union of 2–4 circles); base `#e8b480`; draw cached choroidal ribbons inside (`choroidalVesselsIn` exists, so raise its alpha); pigment at the edge | https://eyerounds.org/atlas/pages/AMD.htm |
| Wet AMD / subretinal haemorrhage | Dark red, irregular, ill-defined, deep (vessels pass over); grey-green CNV membrane; exudate rim | Shape OK but looks like a sticker (hard edge, flat fill) | Soft feathered edge, mottled α, CNV `rgba(110,120,90,0.5)` blurred | https://eyerounds.org/atlas/pages/ARMD-with-CNVM.html |
| CRAO whitening | Milky **creamy** opacification densest perifoveally (1.5–3 mm ring), fading by the arcades; smooth, not lumpy; threadlike arteries; box-carring | Concept right; whitening is **lumpy white clouds** and runs as a band to the nasal edge | Smooth radial mask (peak at 2 mm from the fovea), colour `rgba(238,226,200,0.7)`; less nasal spread | https://eyerounds.org/atlas/pages/CRAO/index.htm |
| Cherry-red spot | The fovea keeps normal deep red-orange (choroid showing through) against the white; it is not brighter red | **Saturated red bullseye** with a darker core | A single soft spot, `#b0281a` → transparent, radius about 0.35 mm, no inner ring | https://eyerounds.org/atlas/pages/CRAO/index.htm |
| BRAO + Hollenhorst plaque | Bright yellow-orange **refractile** glint at an arteriolar bifurcation, wider than the vessel; whitening is a **wedge downstream** of the plaque that respects the horizontal raphe | Plaque a tiny dot; whitening a **free-floating ellipse** | Plaque: 1.3× vessel width, `#f8d070` with a white spec; whitening: union of 0.4 mm-wide buffers along the occluded branch's descendants (painting only) | https://eyerounds.org/atlas/pages/Hollenhorst-plaque.htm (only an angiogram was viewed; colour from knowledge) |
| CRVO | "Blood and thunder": **flame haemorrhages in all four quadrants, densest around the disc**, dilated **tortuous** dark veins, CWS, swollen disc | Sparse dots and spindles; veins barely changed; disc margin almost normal; reads like mild NPDR | Density ∝ 1/distance from the disc, radial orientation; veins 1.6× width and more wiggle when `venousDilation`; apply the oedema veil | https://eyerounds.org/atlas/pages/CRVO/index.htm |
| Retinal detachment | Grey-white, translucent, corrugated or billowing retina; vessels darker and following the folds; loses the orange colour; no bright outline | good (grey, folds, vessels carried); boundary has a **bright white rim** | Edge as a soft 0.3 mm gradient; optional faint pigmented demarcation only when chronic | https://eyerounds.org/atlas/pages/rhegmatogenous-ret-detach-macula-off.htm |
| Retinal tear (horseshoe) | Red horseshoe gap with a grey operculum or flap, anterior to the equator, usually superior | Not in the 1× field (periphery); not checked | — | *(knowledge)* |
| Lattice | Circumferential spindles of thin retina with white sclerosed vessels and pigment, **at or anterior to the equator** | White crossed "stitches" plus pigment, about 6 mm from the disc | Fewer, finer white lines inside an oval of slightly paler retina; place at the extreme edge (see §4) | https://eyerounds.org/atlas/pages/lattice-degeneration.htm |
| Choroidal naevus | Flat slate- or olive-grey, **feathery ill-defined** margin, 1–3 DD, often with overlying drusen | Round grey disc, too opaque and uniform | α 0.35–0.5, `rgba(80,90,85,·)` in `multiply`, fbm-masked edge | https://eyerounds.org/atlas/pages/Choroidal-Nevus.html |
| Pigment clumping | Black-brown irregular flecks at the macula over drusen | good-ish | Vary size; `#2a1a10` | https://eyerounds.org/atlas/pages/AMD.htm |
| Macular oedema | Subtle: loss of the foveal reflex, thickened dull or yellowish retina, sometimes faint petaloid cysts; exudate if diabetic | **Grey translucent disc with white dots**, which reads as a mass or drusen | Drop the grey disc; use a 6–10 % desaturation and lightening (`rgba(230,170,120,0.12)`) plus hidden reflex; cysts as 4–8 tiny darker-rimmed petals at α 0.08 | *(knowledge)* |
| Epiretinal membrane | Glistening cellophane sheen, fine **wavy** striae, corkscrew small vessels pulled toward the centre | Symmetric **360° straight white starburst** | 10–20 short wavy striae in one or two directions; a glossy patch `rgba(255,250,240,0.12)`; twist nearby small vessels | https://eyerounds.org/atlas/pages/epiretinal-membrane.htm |
| Macular hole | Round punched-out red-brown hole 250–600 µm (⅙–⅓ DD), **grey cuff**, yellow base dots; no outline | Red disc with a **white outline ring**, about 0.2 mm | Remove the outline; hole `#9a2a18`, radius ≥ 0.15 mm; cuff `rgba(190,180,170,0.35)` 0.25 mm | https://eyerounds.org/atlas/pages/Macular-hole-commotio-retinae-choroidal-rupture.htm |
| PVD / Weiss ring | Thin grey-white translucent ring floater in front of the disc, out of focus (soft) in photos | good, maybe too faint | Slight shadow offset below the ring | https://eyerounds.org/atlas/pages/weiss-ring.html |
| Vitreous haemorrhage | Diffuse red haze that hides detail in proportion to severity; dull reflex | Mild haze only; all detail stays crisp | Haze α 0.3–0.8 by density, plus `blur(2–6px)` **cached** with the world texture | *(knowledge)* |
| Leukocoria | White or yellow-white pupillary reflex | Colour fine; halo issue (§2) | §2 | *(knowledge; https://eyerounds.org/atlas/pages/retinoblastoma.html shows the fundus mass only)* |

---

## 4. Clinical errors (fix first)

1. **Copper wiring makes the arteries yellow threads** (HTN preset, zoom). An optometrist would read this as sheathing
   or ghost vessels. The reflex must stay inside a red-copper column (`paint-vessels.ts` line 197 sets the body to
   `fade` α, and line 228 draws the reflex at 0.5 × width with α 0.8, which outshines the thin, faded body).
2. **CRVO does not look like CRVO.** There is no four-quadrant, disc-centred flame pattern, veins are not visibly
   dilated or tortuous, and the disc is hardly swollen. A player would call it mild NPDR or BRVO.
3. **The normal disc looks pale and overexposed** (cream colour plus a glow halo). This weakens every disc-colour lesson
   (pallor vs normal vs hyperaemic) and the `DiscPreview` reference cards.
4. **Radial white "sunburst" spokes on swollen discs** (papilloedema, HTN grade IV). This is not a real sign. Paton folds
   are concentric arcs, and those are fine. Flames sit inside the disc rim, but they should be peripapillary.
5. **The cherry-red spot is a bright bullseye.** Real: normal-coloured fovea against white retina.
6. **Macular oedema is a grey disc with white dots.** It mimics a lesion; CMO is subtle loss of the reflex and thickening.
7. **Geographic atrophy is a faceted polygon** with no visible choroidal vessels.
8. **IRMA float over the large vessels** in dark purple. They are intraretinal and must sit beneath the major vessels, joined to the capillary bed.
9. **BRAO whitening is not tied to the occluded branch.** The territory must lie downstream of the plaque and respect the raphe.
10. **PRP burns sit under the major arcade vessels**, and every burn is identical. Laser avoids major vessels.
11. **Lattice is drawn in the posterior-pole field** (about 6–7 mm from the disc). It is equatorial. If it must stay inside the
    world square for the game, push it to the outermost 10 % of the field and keep it circumferential. It already is circumferential, which is good.
12. **Red reflex glow spills onto the iris and there are two corneal reflexes.** Both are physically wrong, and they matter for
    Brückner teaching (the reflex must look the same in both eyes).
13. Minor: the macular star is a symmetric 360° burst (it is usually nasal-predominant). The ERM and hole starburst is radial and
    symmetric. The glaucoma bayonet vessels form self-loops.

Checked and correct (keep): OD disc on the right and OS on the left; disc 1.76 × 1.88 mm, 4.5 mm nasal and slightly
above the fovea; avascular fovea; inferotemporal Drance haemorrhage; inferior notch; layer order (deep lesions under the vessels,
CWS, flames, NV and preretinal blood over them); RD macula-off covers the fovea; the BIO toggle inverts the image.

---

## 5. Top 10 changes — realism gained per unit of work

1. **Background palette and fall-off** (§1.1): more saturation, near-zero blue, 45 % darker periphery, a true dark tone.
   About 20 lines in `TONES` / `paintBackground`. Every case benefits.
2. **Disc repaint** (§1.3): remove the glow and sunburst, use orange-yellow rim and warm cup colours, add the cup-wall shadow.
   It is one function, it fixes clinical error 3, and it carries `DiscPreview`.
3. **Vessel colours and edges** (§1.4): brick-red veins instead of purple, no outline, a visible central reflex at zoom.
   This is constants and one layer change; it also fixes copper wiring (error 1).
4. **Texture swap** (§1.2): weaken the fbm clouds and add a world-space detail pattern. This fixes the "no texture at zoom"
   problem in the ophthalmoscope and disc views. Cost is one cached tile.
5. **Macula** (§1.6): a deep-red multiply instead of the brown overlay, remove the ring, dither.
6. **Haemorrhage morphology**: irregular soft blots, feathered NFL-oriented flames, and the CRVO distribution (error 2).
   One file, `paint-lesions.ts`.
7. **NFL striation layer** (§1.5), cached. This is the biggest single "photograph" cue, it powers red-free, and it gives
   flames their orientation.
8. **Lesion fix-ups from §4**: cherry-red, macular oedema, GA, IRMA, BRAO wedge, ERM/hole, PRP variety and vessel avoidance.
   Each is small and local.
9. **Red-free from the green channel** (§2): one cached conversion. Blood turns black, exudates bright, NFL visible.
10. **Red reflex** (§2): remove the halo, use one reflex, colour by `fundusTone`, crescent option. This is SVG only, in `Reflex.tsx`.

Also worth doing after these: exudate and drusen shapes, the tigroid inversion (light ribbons on dark islands), zoom-aware
vignette, and vitreous-haemorrhage blur cached with the texture.

---

### Appendix — what was looked at
Renders: all 19 presets at 1×; normal disc ×5, macula ×4; glaucoma and papilloedema discs ×5; NPDR, HTN, PRP and hole at ×3.5–4;
red-free; ophthalmoscope. Reference photos (EyeRounds): normal adult and child, pigmented (DOA), glaucoma notch, disc
haemorrhage, papilloedema, IRMA and NPDR, PDR, hypertensive and malignant hypertensive retinopathy, intermediate AMD, AMD with pigment,
CNVM, CRAO, CRVO, tessellated fundus, lattice, ERM, Weiss ring, choroidal naevus, macular hole, PRP (in a traction RD), and a
retinoblastoma fundus. Not found or not viewed (Wikimedia was rate-limited): red-free photo, red reflex or leukocoria at arm's
length, colour Hollenhorst plaque, venous beading close-up, boat haemorrhage, horseshoe tear, macular oedema in colour, vitreous haemorrhage.

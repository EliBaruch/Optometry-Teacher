# Eye realism — anterior segment (external eye) research brief

Phase 1, research only. Scope: the base eye painter in `src/render/eye/` as seen from the front
(lids, conjunctiva, sclera, limbus, cornea, AC, iris, lens in the pupil) and the lighting modes.
The fundus is covered in a separate brief.

Method: every gallery preset (`?sandbox=page/render-eye`) plus ~45 single-finding states were
rendered straight from `drawEye` and compared with ~30 clinical photos (EyeRounds atlas, Wikipedia /
Wikimedia Commons). Photos were looked at only; none are copied into the repo. Rows marked
*from knowledge* had no photo checked.

## Constraints for builders

* **The public API does not change**: `EyeState`, `drawEye`, `drawSlitSection`, `eyeGeometry`, the
  geometry of hit targets (cornea centre, `irisR`, reflex position, lid curves) and the test
  expectations in `eye.test.ts`/`features.ts` stay as they are. Changes are paint-only.
* **The eye animates** (blinks, micro-saccades, tear shimmer, AC cell drift). Today only the iris is
  cached (`iris.ts` texture cache). Everything new and expensive (noise, vessel trees, skin texture)
  must be painted **once into an offscreen canvas** keyed on the state fields it depends on, and
  blitted per frame. Suggested split:
  * *skin layer* (key: skinTone, lidSwelling, vesicles/hordeolum/chalazion, seed): static, redrawn only on change;
  * *globe layer* in globe coordinates (key: redness, pattern, sector, SCH, pinguecula, pterygium, chemosis, seed),
    drawn larger than the fissure and **translated by the gaze offset**, then clipped by `fissurePath`;
  * *per frame*: lids/lashes (blink), lid shadows, reflections, tear meniscus, AC cells.
  Bucket the device scale as `iris.ts` does (0.25 steps) so caches stay small.
* Do not rely on `ctx.filter = 'blur()'` per frame (slow; Safari support is recent and patchy). For soft
  edges use pre-blurred cached sprites, `shadowBlur` on a single fill, or draw at ½ size and upscale.
* Outside the instrument view the app is bright "Clinic Glass": the eye canvas sits in a light glass
  card, so the room-light render should read high-key and clean, never dark or moody.
* Optometrists are never titled "Doctor" in anything this work produces.

---

## 1. Base healthy eye — where we depart from real photos (ranked)

References: healthy external eye
<https://commons.wikimedia.org/wiki/File:Human_eye_with_blood_vessels.jpg>; iris macro
<https://commons.wikimedia.org/wiki/File:Human_eye_close_up,_anterior_view.jpg>; slit-lamp
diffuse <https://eyerounds.org/atlas/pages/Normal-Cornea/index.htm>; light-iris detail
<https://eyerounds.org/atlas/pages/NVI/index.htm> (good iris stroma even though it shows NVI).

Overall verdict: the render reads as a clean **vector illustration**: flat fills, hard strokes,
evenly spaced repeats, banded gradients. Real eyes are low-saturation, soft-edged and textured at
several scales. Most of the realism comes from items 1–6.

### 1.1 Iris: "leopard spot" crypts and beaded ruff (highest impact)
* **Real:** the iris is radial trabeculae (pale strands) over a darker stroma. **Fuchs crypts** are
  almond-shaped dark gaps *elongated radially*, 0.2–1 mm, clustered just outside the collarette and
  sparse in the periphery. The **collarette** is an irregular zig-zag ridge about 1.5 mm from the pupil
  margin (≈ ⅓ of the way out). The pupillary zone is often a different shade (central heterochromia:
  yellow-brown ring in blue or green eyes, very common). The outer ciliary zone shows 3–5 broken
  **circumferential contraction furrows**. There is a dark peripheral limbal band, and a few naevi or freckles
  (flat, brown, 0.2–0.5 mm). The **pupillary ruff** is a thin (0.1–0.2 mm) dark brown-black crenellated
  rim, not beads. Brown irises: velvety, crypts show as deeper brown with orange-tan trabeculae.
* **Ours:** round, near-black blobs of similar size spaced evenly round the iris; collarette a pale,
  very regular jagged ring; ruff a ring of reddish-brown dots; trabeculae thin white hair-lines of
  uniform width; no furrows. The dark-brown iris is almost featureless apart from one orange ring.
* **Paint:** in `paintIris` (cached, so cost is free):
  * Crypts: 8–20 per eye, ellipses with the long axis radial (aspect 2.5–4:1), 0.25–0.9 mm long; fill with
    the *stroma shadow* colour (iris base darkened 35–50 %, not black, alpha 0.55–0.8), plus a 1-px
    lighter rim on the pupil-side edge (trabecula catching light). 60 % placed 0–0.8 mm outside the
    collarette, the rest scattered. Jitter angle ±8°.
  * Trabeculae: 150–300 strokes, widths 0.03–0.12 mm, alpha 0.15–0.4, colour iris base lightened
    25–45 % (blue: `#b9c8d6`; green: `#c7c99a`; brown: `#b07a45`), with gentle S-curves and occasional
    forks. Draw darker gaps between them first (stroma shadow), then strands, so the texture has depth.
  * Collarette: closed path at r = pupilR + 1.2–1.8 mm, radius noise of ±0.25 mm at 12–20 lobes with
    random (not alternating) amplitudes; stroke 0.15 mm, light colour, alpha 0.5, with a soft
    0.4 mm shadow on its outer side.
  * Pupillary zone: `irisLook` already adds central heterochromia for some colours; make it
    visible: radial gradient pupilR → collarette, yellow-brown `#9a7a3e` at alpha 0.35–0.6 in
    about half of blue/green seeds, ending exactly at the collarette.
  * Contraction furrows: 3–5 concentric arcs at 70–90 % of R, each covering 40–120°, stroke
    0.05 mm dark at alpha 0.25.
  * Ruff: continuous dark band `#2a1a12` 0.12–0.2 mm wide with a fine 40–60-step crenellated outer
    edge (amplitude 0.04 mm); no separate dots.
  * Texture: multiply a cached 256² seeded value-noise tile (2 octaves) at alpha 0.08 to break the
    vector look.

### 1.2 Limbus: hard black ring
* **Real:** the cornea–sclera junction is a soft 0.5–1 mm grey-white transition where translucent
  sclera overlaps the clear cornea (wider above and below: the visible cornea is horizontally oval,
  ≈ 11.7 × 10.6 mm). A dark limbal ring is in the *iris* periphery seen through the cornea, not at
  the edge of the cornea.
* **Ours:** a crisp dark stroke at the corneal edge; with arcus or a pale iris it reads like a
  contact-lens edge.
* **Paint:** remove the dark edge stroke. Draw an annulus from R − 0.15 mm to R + 0.7 mm as a radial
  gradient `rgba(236,230,224,0)` → `rgba(236,230,224,0.75)` → sclera colour, blending the iris into the
  sclera. Keep the limbal darkening inside the iris (`look.limbal`, alpha ≤ 0.6) and keep it to
  0.4–0.8 mm.

### 1.3 Conjunctival / episcleral vessels: uniform random lines
* **Real (white eye):** few, fine, wavy vessels running **radially from the fornices and canthi toward
  the limbus**, branching dichotomously and tapering; densest near the canthi and under the lids, nearly
  absent in the 2–3 mm round the limbus (only a fine palisade). Two depths: crisp bright-red
  superficial conjunctival vessels (move with the conjunctiva) over blurred, purplish, straighter
  episcleral vessels.
* **Ours:** pinkish-red polylines of near-constant width, random orientation (many run vertically or
  cross each other), concentrated in two blocks either side of the cornea; one depth only.
* **Paint:** build a vessel *tree* once per seed into the globe layer: 6–10 trunks starting at the
  upper/lower fissure edge and canthi, aimed at the limbus ± 25°, random-walk with curvature noise,
  dichotomous branches every 1.5–3 mm, width 0.12 → 0.02 mm, alpha falling to 0 at 1.5–2.5 mm from
  the limbus. Superficial colour `#c23b3b` at alpha 0.35–0.55; deep layer: same trees offset by
  0.2 mm, width × 2.5, colour `#8a3a5a`, alpha 0.18, pre-blurred (`shadowBlur` 0.15 mm) or drawn
  into a ½-size canvas. Use `taper()` (already in `globe.ts`) for every vessel.

### 1.4 Sclera: grey bands instead of a lit, curved, wet globe
* **Real:** warm ivory-white (`#f2ebe4` near the limbus), getting darker and pinker toward the canthi
  (`#d7c2b8`) because of curvature, the lid shadow and thinner, more vascular conjunctiva there. There is a clear
  **shadow band 1–2 mm under the upper lid** (lid and lashes), a slight yellowish tint in older
  people, and a faint bluish tint only in children. Fine glossy highlights along the bulbar surface.
* **Ours:** greyish, with visible concentric elliptical bands (gradient banding plus stacked
  translucent ellipses) and a cool blue overlay (`rgba(150,160,190,0.18)` in `drawSclera`) that greys
  adults' sclera.
* **Paint:** one radial gradient centred on the cornea (radius ≈ 14 mm, slightly flattened) from
  `#f3ece6` → `#e6d8d0` (0.6) → `#c9aea6` (1.0); multiply a vertical gradient under the upper lid
  `rgba(70,40,35,0.32)` → 0 over 1.8 mm; restrict the blue tint to age < 12 (age isn't in `EyeState`:
  tie it to the existing tint parameter or drop it); overlay a 2 % noise tile to kill banding.
  Add 2–3 faint elongated specular streaks (`rgba(255,255,255,0.18)`, 3 × 0.3 mm) on the temporal and nasal
  bulbar conjunctiva, following the globe curve.

### 1.5 Corneal reflections and tear film
* **Real:** one bright, *small* catch-light (window, ring light or lamp) at the upper-temporal
  paracentral cornea, slightly curved by the dome, edges soft at 0.05 mm; a faint full-cornea mirror
  of the environment (very low contrast); a bright **tear meniscus** line 0.2–0.4 mm along the
  lower lid margin, glinting where it meets the cornea; small secondary glints on the conjunctiva.
* **Ours:** a large (≈ 1.5 × 1.25 mm) four-pane opaque white window — reads as a cartoon; no tear
  meniscus in room light (a grey band at the lower limbus instead).
* **Paint:** shrink the window to ≈ 0.9 × 0.7 mm, alpha 0.9 centre falling to 0.6 at the panes'
  outer edges, add a 0.1 mm white bloom; add a faint (`rgba(255,255,255,0.06)`) wide
  soft-light gradient over the upper half of the cornea (sky reflection); draw the lower tear
  meniscus as a 0.3 mm band: `rgba(255,255,255,0.55)` top edge highlight, `rgba(200,210,220,0.25)`
  body, following the lower lid curve within the fissure; a 0.15 mm meniscus on the upper lid at
  alpha 0.25. Keep the `shimmer` animation on the meniscus highlight (cheap).

### 1.6 Caruncle and plica semilunaris
* **Real:** caruncle = pink-salmon fleshy mound (`#d9908a` with paler `#e8b8a8` lobules), ≈ 3–4 mm
  wide, with a glistening highlight and a few fine pale hairs; **plica** = vertical crescent fold 1–2 mm
  lateral to it, slightly translucent pink, concave toward the cornea. The medial canthus is rounded
  (lacus lacrimalis), not a sharp point.
* **Ours:** a diffuse pink radial glow with one white dot; no plica; medial canthus comes to a sharp
  point like the lateral one.
* **Paint:** in `drawCaruncle`: a lobulated blob (6–9 overlapping ellipses 0.6–1 mm) with a radial
  gradient `#e4a59c` → `#c4746e`, a 0.4 mm specular `rgba(255,255,255,0.5)`, 4–6 hair strokes
  0.6 mm `rgba(240,225,210,0.6)`; plica as a 0.8 mm-wide crescent `rgba(220,140,140,0.35)` with a
  darker lateral edge. Round the medial canthus: radius ≈ 1.5 mm in `fissurePath` (paint only;
  the fissure clip may get slightly wider medially, but do not move the hit geometry).

### 1.7 Lashes
* **Real:** upper 90–160 lashes in 2–3 irregular rows, 8–12 mm long, curving up and out (more curl
  laterally), sparse near the medial canthus, often **clumped in 2–4**, tapering from 0.1 mm, darker at the
  base; they cast fine shadows on the upper cornea and sclera. Lower 50–80 lashes, 5–7 mm, pointing down and out.
* **Ours:** evenly spaced, similar-length, nearly straight strokes like a fringe; uniform darkness;
  no lash shadows.
* **Paint:** generate lashes in clumps (Poisson spacing, 1–4 per clump converging at the tip),
  quadratic curves with curl increasing laterally, length 7–11 mm with ±20 % jitter, width 0.09 →
  0.01 mm via `taperedLash`, colour `#1e1612`–`#3a2a20`. Cache the lash path set per seed (only the lid
  transform changes on blink). Lash shadow: draw the same set offset (+0.4 mm y) on the globe layer
  at `rgba(40,20,20,0.12)`.

### 1.8 Lid margins
* **Real:** the margin is a 2 mm flat strip, foreshortened. Upper: barely visible behind the lashes.
  Lower: a wet, pale-pink strip (`#d8a09a`) with a grey line, a row of meibomian orifices (tiny,
  slightly irregular, *not* evenly spaced, alpha-subtle) and a glossy mucocutaneous junction meeting
  the tear meniscus.
* **Ours:** a uniform saturated pink band with perfectly regular white dots; the upper margin is a thick
  dark-brown band.
* **Paint:** lower margin gradient skin → `#d9a29b` → `#c98a86` (wet edge) over 1.2 mm; orifices
  25–30 dots, 0.08 mm, jittered spacing ±30 %, `rgba(240,220,200,0.35)`; thin glossy highlight along
  the posterior edge. Upper margin: thin it to ≈ 0.6 mm, colour `#5a3a32`, mostly hidden by lashes.

### 1.9 Periocular skin
* **Real:** warm and textured: pores and fine wrinkles (lower lid horizontal creases, crow's-feet
  laterally), a soft lid-crease shadow (the skin fold) 4–8 mm above the lashes, a slightly glossy
  pretarsal strip, tone variation (pinker at the margins, slightly violet-brown at the medial canthus).
* **Ours:** a flat tan gradient with concentric pale "ring" strokes above and below the eye (they look
  like drawn outlines, especially with lid oedema).
* **Paint:** skin layer (cached): base tone, multiply a 2-octave noise tile (alpha 0.05), plus
  40–80 short wrinkle arcs on the lower lid / lateral canthus (`rgba(90,50,40,0.06)`, 0.05 mm); the
  crease as a *shadow* gradient (dark below the fold edge, lit above), not a line; replace the
  concentric pale ellipses with one broad soft highlight on the brow bone and one on the upper
  pretarsal skin (`rgba(255,240,230,0.12)`).

### 1.10 Global tone
* **Real:** high-key, low saturation (healthy sclera saturation < 8 %), strongest contrast at the
  pupil and lash line; warm-neutral white balance.
* **Ours:** room light adds a purple-black vignette `rgba(14,8,24,0.45)`, which cools and muddies the skin;
  reds are over-saturated in all redness states.
* **Paint:** vignette `rgba(45,28,22,0.25)`; cap vessel/injection saturation (see findings);
  optional final 2 % noise over the whole canvas to unify the illustration (cached tile).

---

## 2. Lighting modes

| Mode | Should look like | Ours now | Fix |
|---|---|---|---|
| **room** | Bright, diffuse, warm-neutral; small window catch-light; tear meniscus glint; everything visible. | Good brightness; purple vignette; big window reflex. | Warm vignette (1.10); smaller reflex (1.5). |
| **penlight** | Pool of warm light (halogen ≈ 3000 K, `rgb(255,225,180)`) centred on the cornea, falling off over the lids; one crisp Purkinje-I reflex ≈ 0.3–0.5 mm, slightly nasal of centre (kappa); the pupil should look constricted (state-driven — consumers should pass a smaller `pupilMm`). The iris shows its true colour, warmer. | Reasonable; radial multiply shows visible banding steps on skin; reflex good. | Add a 2 % noise dither to the multiply gradient; warm the centre stop to `rgb(255,238,215)`. |
| **dim** | Room lights off: neutral low key (≈ 25–35 % luminance), no window reflection (there is no lit window), maybe one faint small reflex from the fixation light; dilated pupil. | Purple multiply `rgb(88,80,100)`; window reflex still drawn (alpha 0.35). | Multiply `rgb(78,74,72)`; drop the window in dim, keep only the point reflex. |
| **slit** (no beam / with beam) | Surround almost black but not empty: slit lamps add low diffuse fill, so lids and sclera show at ≈ 8–12 % luminance, neutral. The beam is warm white (halogen `#fff3df`) or cool LED (`#f3f7ff`). Optic section: cornea a grey-blue translucent curved parallelogram with bright epithelial and endothelial edges, AC optically empty (black), iris lit in its own colour, lens with layered zones. Where the beam hits the limbus/sclera you get a bright diffuse scleral scatter glow and a halo round the limbus (*sclerotic scatter*). | Maroon-tinted multiply `rgb(46,40,52)`; VH sections look right in geometry and colour; no scleral scatter where the beam meets the limbus. | Neutral multiply `rgb(34,33,36)`; at the beam–limbus intersection add a soft 1.5 mm `rgba(255,245,230,0.5)` glow on the sclera (`screen`); thin bright limbal halo `rgba(255,255,255,0.15)` when the beam is on the limbus. |
| **cobalt** | Deep blue-violet scene (`#1c2a8c` → `#0a0f3a` periphery); sclera the brightest blue (scatters), iris dark, skin and lashes near black-blue. With fluorescein: the whole tear film glows faintly **yellow-green** (`rgba(150,255,80,0.10)` over the cornea), a bright meniscus 0.3 mm on **both** lid margins, stained areas vivid yellow-green `#a8ff3c`/`#7cfc00` with soft bloom; defects have blurred margins (dye diffuses into the stroma within a minute or two). | Blue multiply, good mood; only the lower meniscus; no tear-film wash; stain dots and defects are cyan/white-green and look like white lights. | Recolour stains to yellow-green (core `#c8ff6a`, glow `rgba(124,252,0,0.45)`); add tear-film wash and upper meniscus; blur defect margins 0.15–0.3 mm. Ref: <https://eyerounds.org/atlas/pages/corneal-abrasion/index.htm>, <https://eyerounds.org/atlas/pages/Punctate-epithelial-erosions/index.htm>. |

---

## 3. Findings table

Verdicts: **good** · **needs work** (right idea, unrealistic) · **wrong** (clinically misleading) ·
**invisible** (drawn but cannot be seen at play size) · **not drawn**.

### Conjunctiva / sclera
| Finding | Real appearance | Verdict | Fix | Ref |
|---|---|---|---|---|
| Diffuse injection | Whole bulbar conj pink-red, **maximal in the fornices and canthi, fading toward the limbus**; engorged tortuous vessels on a pink background; palpebral conj and lid margins also red. | needs work | The sclera background stays white: add a pink wash `rgba(214,90,90, 0.10→0.38·redness)` graded from the fissure edges (strong) to 2 mm from the limbus (weak); vessel width × (1 + 0.8·redness); cap vessel colour at `#c8363a`. | <https://en.wikipedia.org/wiki/Conjunctivitis> |
| Ciliary flush | Dusky violaceous red ring 2–3 mm wide hugging the limbus, made of fine straight radial deep vessels, does not blanch; peripheral conj relatively white. | needs work | Ring OK but too pink and too pale: use `rgba(140,40,80,0.5)` → 0 over 3 mm, fine radial lines 0.03 mm at 0.3 alpha; reduce superficial vessel engorgement in this pattern (see AAC error 4.6). | from knowledge |
| Sectoral injection (episcleritis) | A wedge (usually interpalpebral, temporal or nasal) of large engorged radial vessels on a **salmon-pink background**, sharply limited to the sector. | needs work | Ours: parallel horizontal lines, no background. Use the radial vessel tree within the sector, wash `rgba(230,110,100,0.3)` with soft sector edges. | <https://en.wikipedia.org/wiki/Episcleritis> |
| Subconjunctival haemorrhage | Bright, opaque red (`#c41e1e` core, `#e0553a` thin edges), **irregular, feathery, streaky edges**, flat, vessels visible over it, often spares a 1 mm rim at the limbus. | needs work | Ours is a polygon with straight cuts. Blob with 24–40 points and fractal jitter; 3 density layers (alpha 0.95 core, 0.6, 0.3 feathered edge); draw conj vessels *over* it; keep the white limbal rim. | <https://en.wikipedia.org/wiki/Subconjunctival_bleeding> |
| Chemosis | Glassy, translucent, jelly-like swelling of the bulbar conj; may bulge over the lower lid margin as a fluid fold; vessels look spread apart; glistening highlights. | invisible | Draw a raised translucent fold along the lower fissure (and canthi): `rgba(240,225,210,0.35)` body, white specular ridge 0.2 mm, a shadow line under it; lower vessel contrast inside the area by 40 %. | <https://en.wikipedia.org/wiki/Chemosis> |
| Pinguecula | Yellow-tan/ivory, slightly raised, triangular-oval deposit at 3 or 9 o'clock (nasal more often), 1–3 mm, next to but **not crossing** the limbus; fine vessels round it. | needs work | Location right (nasal). Colour too saturated: `#e6d2a6` centre → `#efe2c6` edge at alpha 0.75, soft edge 0.3 mm, faint highlight, 2–3 vessels skirting it. | <https://eyerounds.org/atlas/pages/Pinguecula/index.htm> |
| Pterygium | Triangular fleshy fibrovascular wing from nasal conj onto the cornea; **body salmon-pink and vascular**, raised; **head** grey-white flat cap on the cornea, sometimes with an iron (Stocker) line ahead of it. | needs work | Location right (nasal). The head is bright white and the vessels are straight and parallel. Body `rgba(225,150,130,0.6)` with converging tortuous vessels; head `rgba(210,205,200,0.7)` with a fuzzy leading edge; optional 0.1 mm brown line just ahead. | <https://eyerounds.org/atlas/pages/Pterygium/index.htm> |
| Mucopurulent discharge | Creamy yellow-white globs in the lashes and the medial canthus, crusts matting the lashes, a sticky film in the meniscus. | needs work | Blobs OK; add glossy highlights, crusted lash clumps at the upper and lower lash line, a yellowish meniscus. | from knowledge |
| Stringy discharge | White ropy mucus strands in the inferior fornix/meniscus (allergic). | invisible | Thicker (0.2–0.4 mm) semi-opaque white strands `rgba(245,245,240,0.7)` with highlights, 1–3 strands. | from knowledge |
| Watery discharge | Raised tear meniscus, tears on the lashes, wet glints. | needs work | A taller (0.6 mm) meniscus plus 2–3 droplet highlights on the lower lashes. | from knowledge |
| Papillae (fine) | Velvety red palpebral conj, a mosaic of tiny polygonal mounds each with a central vessel tuft. | needs work | Ours: red dots on a band. Tiles 0.2–0.3 mm with paler septa, a dark-red centre dot, overall velvet noise. | from knowledge |
| Giant papillae | ≥ 1 mm flat-topped polygonal **cobblestones on the upper tarsal plate** (everted lid), salmon-pink with white glints and mucus between. | **wrong place** + needs work | See 4.1. Polygons (Voronoi) 1–1.5 mm, flat tops with a specular dot each, mucus strands in the grooves. | <https://eyerounds.org/atlas/pages/Palpebral-vernal-keratoconjunctivitis-VKC/index.htm> |
| Follicles | Pale grey-white **translucent** domes 0.5–1.5 mm in the inferior fornix, vessels running round and over the base, avascular centre, glistening. | needs work | Ours: opaque white bubbles. Fill `rgba(235,220,210,0.45)`, rim vessels, a small specular dot, stronger in the fornix. | <https://eyerounds.org/atlas/pages/follicular-conjunctivitis/index.htm> |

### Lids
| Finding | Real appearance | Verdict | Fix | Ref |
|---|---|---|---|---|
| Anterior blepharitis | Red, thickened, rounded lid margins; scales and **collarettes** (cuffs) round the lash bases; telangiectasia. | needs work | Ours: a uniform saturated red band with yellow dots. Thin hyperaemia gradient, irregular cream flakes wrapping the lash bases (0.2–0.4 mm), fine margin vessels. | <https://eyerounds.org/atlas/pages/blepharitis/index.htm> |
| MGD | Posterior margin: capped or pouting orifices with yellow-white plugs, telangiectasia, frothy tears. | needs work | Irregular orifice row with cream caps, frothy bubbles in the meniscus. | <https://eyerounds.org/atlas/pages/Meibomian-gland-disease/index.htm> |
| Hordeolum | Tender **diffuse** red swelling at the lid margin with a yellow pus point at a lash follicle; the surrounding lid is oedematous and pink. | needs work | Ours: a glossy cherry sphere. Wide soft erythema (r 4–6 mm) fading into the skin, low dome with matte skin texture, a small yellow point at the lash line. | <https://en.wikipedia.org/wiki/Stye> |
| Chalazion | Firm, round, skin-coloured, painless lump in the tarsus 2–6 mm from the margin; skin stretched, slightly shiny; sometimes red conj on eversion. | needs work | Location OK. Reduce the sphere shading; skin tone with a subtle highlight and a soft lower shadow. | <https://eyerounds.org/atlas/pages/Chalazia/index.htm> |
| Zoster vesicles | Clusters of 2–4 mm clear/turbid vesicles and haemorrhagic or yellow crusts on an erythematous base, in the V1 dermatome (forehead, upper lid, side and tip of the nose), stopping at the midline; marked lid oedema. | needs work | Vesicles too small and scattered. Grouped clusters, domes with highlights, dark-red crusts, a broader erythema; pair with `lidSwelling`. | <https://en.wikipedia.org/wiki/Herpes_zoster_ophthalmicus> |
| Lid oedema | Puffy, smooth, tight, shiny lids, crease effaced, narrowed fissure, slight pink or violet tint. | **wrong** (reads as pale stripes) | Remove the pale bars; enlarge the soft lid volume with a broad highlight and shadow, and fade the crease. | from knowledge |
| Ptosis | Upper lid margin low (MRD1 < 2 mm), covering the upper pupil in severe cases; lid crease higher or absent (aponeurotic), brow raised. | good | Optional: raise the crease 2–3 mm and lift the brow highlight. | from knowledge |

### Cornea
| Finding | Real appearance | Verdict | Fix | Ref |
|---|---|---|---|---|
| Corneal oedema (AAC) | "Steamy" ground-glass cornea, blurred iris detail, **dull broken light reflex**, mid-dilated vertically oval pupil, ciliary flush. | needs work | Haze good. See 4.5: the reflex must break up. Add microcyst stipple (0.03 mm dots alpha 0.15). | <https://en.wikipedia.org/wiki/Acute_angle-closure_glaucoma> |
| HSV dendrite (white light) | Subtle grey, slightly opaque branching line with terminal bulbs; easy to miss without stain. | needs work | Ours: bright white thick line. Grey `rgba(200,205,210,0.45)`, 0.1–0.15 mm, broken glints. | <https://eyerounds.org/atlas/pages/HSV-dendrite/index.htm> |
| Microbial ulcer | Dense creamy-white/yellow stromal infiltrate with **fuzzy edges**, a grey oedema halo, an overlying epithelial defect, intense injection, ± hypopyon. | needs work | Ours: crisp glossy white disc. Core `#efe7c8`, feathered 0.4 mm edge, grey halo r × 1.6 at alpha 0.3, irregular outline. | <https://eyerounds.org/atlas/pages/Pseudomonas-keratitis/index.htm> |
| Infiltrate (marginal / CL) | Small 0.5–1.5 mm grey-white stromal spot, often peripheral with a **clear zone to the limbus**, intact epithelium. | needs work | Soft edge, a slightly grey colour, a 1 mm clear gap from the limbus. | from knowledge |
| Keratic precipitates | Grey-white dots on the endothelium in the **inferior cornea, Arlt's triangle (apex up)**; fine (non-granulomatous) or large greasy "mutton-fat" (granulomatous). | needs work | Placement plausible; dots too bright and uniform. Grey `rgba(225,225,215,0.6)`, size gradient (larger inferiorly), a soft edge. | <https://eyerounds.org/atlas/pages/KP-Mutton-Fat-keratic-PPT/index.htm> |
| Abrasion (white light) | Hard to see: a faint irregular edge, a slightly dull reflex over it. | good | — (cobalt is where it should show). | from knowledge |
| Metallic FB + rust ring | Dark brown/black speck 0.2–0.5 mm with a **brownish-orange** halo, often off the visual axis. | needs work | The ring is too saturated orange and uniform: `rgba(150,85,40,0.7)` → 0 with a mottled edge; a darker speck. | <https://eyerounds.org/atlas/pages/metallic-FB-cornea/index.htm> |
| Punctate keratitis (white) | Barely visible without stain. | good | — | <https://eyerounds.org/atlas/pages/Punctate-epithelial-erosions/index.htm> |
| Arcus | Grey-white band 1–2 mm wide inside the limbus, **sharp outer edge, a clear lucid interval** to the limbus, diffuse inner edge; starts superior and inferior. | needs work | Band good; remove the dark limbal ring (1.2); make it denser at 12 and 6 o'clock. | <https://eyerounds.org/atlas/pages/Arcus/index.htm> |
| Cone thinning / Vogt striae / Fleischer ring | Keratoconus: inferior-central conical protrusion (visible in profile, Munson), fine vertical stromal striae, and an iron ring round the cone base (brown, best seen in cobalt). | not drawn | Fleischer: a 0.2 mm brown ring `rgba(140,90,40,0.5)` round a 4–5 mm cone, inferior-central; striae only in the slit view. | <https://eyerounds.org/atlas/pages/keratoconus/index.htm> (not viewed) |
| Pannus | Superior peripheral fibrovascular ingrowth: vessels crossing the limbus 1–3 mm onto the cornea with grey haze. | **wrong** (mapped to global haze) | See 4.3. | from knowledge |
| Reduced TBUT | With fluorescein, dark spots or streaks appear in the green tear film within < 10 s of a blink. | not drawn | Time-based dark blotches in the cobalt tear wash (needs the wash first). | from knowledge |
| Pseudodendrite | Raised, grey, poorly staining branching lesion **without terminal bulbs** (zoster, CL, healing). | **wrong** (drawn as an HSV dendrite) | See 4.2. | from knowledge |

### Anterior chamber, lens, iris
| Finding | Real appearance | Verdict | Fix | Ref |
|---|---|---|---|---|
| Hypopyon | Creamy white-yellow layered pus with a flat level, slightly translucent upper edge. | good / needs work | Lower the opacity of the top 0.3 mm; ivory `#efe6cc`, not cream-beige. | <https://en.wikipedia.org/wiki/Hypopyon> |
| Hyphaema | **Dark red** (`#7a1a1e` → `#5a1014` at the bottom) layered blood with a flat level; red-cell haze above in fresh bleeds; can clot dark. | needs work | Ours: a flat bright crimson block. Darken it, add a vertical density gradient and a faint haze above the level. | <https://eyerounds.org/atlas/pages/Hyphema/index.htm> |
| Nuclear cataract | Yellow-brown (brunescent) to grey-green opalescent central lens in direct light, reducing the red reflex. | good | Optional grey-green variant for mild NS. | <https://eyerounds.org/atlas/pages/Nuclear-sclerotic-cataract/index.htm> |
| Cortical cataract | Feathery grey-white spokes from the periphery pointing centrally, often inferonasal first; dark silhouettes in retro-illumination. | needs work | Ours: hard geometric white triangles evenly round 360°. Irregular, feathered, varying widths, clustered inferonasally. | from knowledge |
| PSC | Granular central plaque at the posterior pole of the lens; subtle in direct light, a dark plaque in retro. | needs work | Fine; add a dark central plaque when the red reflex is shown. | from knowledge |
| IOL | Circular optic edge (5.5–6 mm) seen in a dilated pupil, extra paired Purkinje reflexes, ± capsule opacity. | needs work | Add a second small bright reflex and a faint capsulorhexis edge. | from knowledge |
| Rubeosis (NVI) | Fine, tortuous, **irregular red vessels on the iris surface** starting at the pupil margin; clearly visible in light irises at the slit lamp. | **invisible** | Width 0.04–0.06 mm (not 0.9 px), `rgba(190,40,45,0.85)`, draw after the pupillary-zone darkening, tortuous and branching, plus tufts at the margin. | <https://eyerounds.org/atlas/pages/NVI/index.htm> |
| Posterior synechiae | Irregular, scalloped or festooned pupil, obvious on dilation; pigment on the anterior lens. | good | Add pigment dots on the lens at the adhesion points. | <https://eyerounds.org/atlas/pages/Central-posterior-synechiae/index.htm> |
| Iris naevus | Flat, darker-brown patch, 1–3 mm, slightly irregular border, may distort the stroma pattern. | **invisible** at play size on dark irises; small on light ones | 1.5–3 mm with a feathered edge, darker `#3c2416` at alpha 0.85, place in the visible lower 270°. | <https://eyerounds.org/atlas/pages/iris-nevus/index.htm> |
| Heterochromia / transillumination | Different iris colours; TIDs = radial or patchy red glow through the iris on retro-illumination. | not drawn | Map `heterochromia` to a different `irisColor` per eye or a sector colour; TIDs only in retro/dim. | from knowledge |
| AC cells & flare (slit) | Cells: tiny (≈ 0.02–0.05 mm) white specks drifting **only inside the beam**; flare: a milky haze filling the beam path (Tyndall). | good | Cells slightly large; scale with magnification. | from knowledge |
| Van Herick optic section | Cornea a bright parallelogram; a dark gap; iris lit; gap/CT ratio defines the grade. | good | Add scleral scatter (section 2). | from knowledge |

### Fluorescein (cobalt)
| Pattern | Real | Verdict | Fix |
|---|---|---|---|
| Inferior / diffuse / interpalpebral punctate | Fine yellow-green pinpoints on a faintly green tear film; interpalpebral = 3 and 9 o'clock band including the adjacent conj. | needs work (colour) | Yellow-green dots, soft bloom; the interpalpebral pattern should reach the nasal and temporal conj triangles. |
| Linear abrasion / round ulcer | Bright uniform green area with a blurred margin, brightest at the edge. | needs work | Recolour; blur the margin; the ulcer bed glows brighter than the surrounding film. |
| Dendritic | The ulcer bed stains bright green along the branches with **terminal bulbs**. | good shape, wrong colour | Recolour; slight bleed. |
| Vertical linear scratches | Several fine vertical lines on the **superior** cornea (FB under the upper lid). | good | — |
| Focal (FB) | A small stain ring round the embedded FB. | good | — |

---

## 4. Clinical errors (fix first)

1. **Giant papillae shown on the lower palpebral conjunctiva** (`palpebral.ts`, lower-lid pull-down).
   GPC and VKC are **superior tarsal** signs, seen only on everting the upper lid. Drawing
   cobblestones in the inferior fornix teaches the wrong exam. Either draw giant papillae only on an
   everted upper lid (new paint path, no API change: e.g. when `giantPapillae` is set, show a strip of
   everted upper tarsus) or, until then, never put them on the lower lid. No current case uses
   `giant-papillae` (only tests), so this is latent, but it is live in the gallery and sandbox.
2. **`pseudodendrite` maps to `dendrite`** (`findings.ts`), so it is painted as an HSV dendrite with
   terminal bulbs. The case text itself (`herpes-zoster-ophthalmicus.ts`) teaches the opposite: raised,
   poorly staining, no bulbs. Latent (no case currently lists it), but it will mislead as soon as a
   case uses it.
3. **`pannus` maps to `cornealHaze: 0.25`**: a uniform haze over the whole cornea, which looks like
   oedema. Pannus is a *superior peripheral* vascular ingrowth across the limbus. Latent.
4. **A rust ring forces `foreignBody: true`** (`findings.ts`), so a rust ring left after FB removal is
   still drawn with the metallic speck in it. Fine for the current FB case (it lists both), wrong for
   any "residual rust ring" case.
5. **The oedematous cornea keeps a crisp four-pane window reflex** (`drawReflections` ignores
   `cornealHaze`). A dull, irregular, broken light reflex is a classic penlight sign of corneal
   oedema in acute angle closure. Scale the window alpha by (1 − 0.7·haze), break it into 6–10
   jittered fragments, and blur the Hirschberg reflex when haze > 0.4.
6. **AAC preset: ciliary flush is buried under large tortuous superficial vessels.** The redness looks
   like conjunctivitis (fornix-maximal) rather than a perilimbal flush. For `ciliary-flush`, keep the
   vessel engorgement mostly within 3 mm of the limbus.
7. **Rubeosis and iris naevus cannot be seen** at play size (vessel width 0.9 px; naevus small, under
   the pupillary darkening or under the lid). A case that hinges on NVI is unanswerable visually.
8. **Fluorescein shows as cyan/white light, not yellow-green**, with no tear-film fluorescence and no
   upper meniscus. Any optometrist would notice the colour at once.
9. **Lid oedema is drawn as pale horizontal bars** above and below the eye: it does not read as swelling.
10. **Hyphaema is bright crimson, flat, opaque**, more like paint than blood. Should be dark red with density
    increasing downward.

Checked and correct: nasal pinguecula/pterygium for OD/OS, caruncle on the nasal side, superior
vertical scratches for a subtarsal FB, inferior SPK, temporal Hirschberg displacement in the OS
esotropia preset, KPs in the inferior cornea, a flat hypopyon/hyphaema level, white-light SPK and abrasion
nearly invisible (correct).

---

## 5. Top 10 changes (visible realism per unit of work)

1. **Iris rebuild inside the cached `paintIris`**: radial almond crypts, irregular collarette,
   pupillary-zone colour, crenellated ruff, contraction furrows, noise multiply (1.1). Zero
   runtime cost, the largest single gain; the iris is the focal point of every view.
2. **Soft limbus**: remove the dark corneal edge stroke, add a scleral overlap gradient (1.2). Small
   change, removes the "contact lens / cartoon" look; also fixes arcus.
3. **Fluorescein recolour + tear-film wash + upper meniscus + blurred defect edges** (2, error 8).
   A small colour/alpha change with a large clinical-credibility gain.
4. **Vessel trees in a cached globe layer** (radial from the fornices, tapered, two depths) plus a
   **redness background wash** for diffuse/sectoral/flush (1.3, table). Fixes every red-eye finding at
   once and enables the gaze-translated cache.
5. **Reflections and tear meniscus**: smaller, softer window; meniscus highlight; haze-dependent
   reflex break-up (1.5, error 5).
6. **Sclera shading**: warm curvature gradient, upper-lid shadow band, drop the grey-blue tint, dither
   to kill banding (1.4); warm the room vignette (1.10).
7. **Lashes in clumps with curl and lash shadow**, cached per seed (1.7).
8. **Clinical-error fixes in `findings.ts`/`palpebral.ts`**: giant papillae off the lower lid,
   pseudodendrite without bulbs and weak stain, pannus as superior vessels, rust ring without
   speck (errors 1–4). Small, contained edits.
9. **Make NVI, naevus, chemosis and stringy mucus visible** (size and contrast changes) and fix lid
   oedema and hyphaema colour (errors 7, 9, 10).
10. **Skin texture layer and caruncle/plica** (1.6, 1.9): a noise multiply, wrinkle arcs, a crease shadow,
    a lobulated caruncle; replace the pale concentric rings. Cached; moderate work, large gain in
    the room view.

Then: softer lesions (SCH feathered edge, ulcer halo, follicles translucent, hordeolum diffuse,
cortical feathered), lighting-mode tints (dim/slit neutral, slit scleral scatter), and the
not-drawn signs (Fleischer ring, TBUT, trichiasis/entropion/ectropion lid shapes, heterochromia).

### Vocabulary signs not drawn at all today
`trichiasis`, `ectropion`, `entropion`, `preauricular-node` (not an eye-close-up sign), `cone-thinning`,
`vogt-striae`, `fleischer-ring`, `reduced-tbut`, `phacodonesis` (needs motion), `transillumination`,
`heterochromia` (the iris code has *central* heterochromia only, which is a normal variant). `pannus` and `pseudodendrite` are
mapped but drawn wrongly (errors 2–3).

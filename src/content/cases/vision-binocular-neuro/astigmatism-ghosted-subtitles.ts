import { buildFindings, type ClinicalCase } from '@core';

/** Regular with-the-rule (mixed) astigmatism in a young screen worker: the cornea is the source. */
const astigmatismGhostedSubtitles: ClinicalCase = {
  id: 'astigmatism-ghosted-subtitles',
  difficulty: 1,
  tags: ['refractive', 'gradual-blur', 'screen-work', 'night-driving'],
  patient: {
    name: 'Imani Brooks',
    age: 26,
    sex: 'F',
    occupation: 'Subtitle editor for a streaming service',
    personality: 'Precise, quick-witted, and personally offended by a badly timed subtitle.',
    avatar: {
      skin: 5,
      hair: 'braids',
      hairColor: '#120c0a',
      irisColor: '#2a1a10',
      glasses: 'none',
      facialHair: 'none',
      headwear: 'none',
      accessory: 'earrings',
      outfit: '#0e7490',
    },
  },
  chiefComplaint:
    "Every letter has a little shadow under it, like someone switched on a drop-shadow effect. My whole job is reading subtitles, so that's a problem. Street signs do it too, and at night the headlights smear into long streaks. By the end of the day my eyes ache.",
  triageNote: 'No glasses for about ten years. Squints at the reception screen. No pain, no redness.',
  history: [
    { id: 'shadow', category: 'symptoms', q: 'When letters blur, do they look out of focus, doubled, or shadowed?', a: 'Shadowed. Each letter has a ghost copy stuck to it, a bit above and below. Some strokes are sharp and others smear.', relevance: 'key' },
    { id: 'far-near', category: 'symptoms', q: 'Is it at distance, up close, or both?', a: 'Both. The monitor at arm\'s length, my phone, the departures board at the station. Nothing is ever quite crisp.', relevance: 'key' },
    { id: 'history', category: 'ocular-history', q: 'Have you ever had glasses or an eye test before?', a: 'From about six. The optician told my mum I had "a rugby-ball cornea". I lost the glasses at fifteen, decided I looked fine without them, and never went back.', relevance: 'key' },
    { id: 'change', category: 'onset', q: 'Has your vision changed quickly over the last year or two?', a: 'Not really. It has been like this for years. I just notice it more since I went full-time on subtitles.', relevance: 'helpful' },
    { id: 'rubbing', category: 'medical', q: 'Do you rub your eyes a lot, or have hay fever, eczema or allergies?', a: 'No allergies, no eczema. I rub them a bit at the end of a long shift, but nothing dramatic.', relevance: 'helpful' },
    { id: 'night', category: 'symptoms', q: 'How is night driving?', a: 'Streetlights turn into little starbursts and oncoming headlights stretch into streaks. I avoid driving after dark if I can.', relevance: 'helpful' },
    { id: 'strain', category: 'symptoms', q: 'Any headaches or eye strain?', a: 'A tight ache over my brows by about four in the afternoon. It goes overnight. No pain in the eyes themselves.', relevance: 'helpful' },
    { id: 'health', category: 'medical', q: 'Any health problems or medicines?', a: 'None. Healthy as anything, apart from too much coffee.', relevance: 'neutral' },
    { id: 'font', category: 'social', q: 'Could it just be the font on your work software?', a: 'I changed the subtitle font three times. The shadow follows me from font to font.', relevance: 'red-herring' },
  ],
  findings: buildFindings(26, {
    va: {
      OD: { uncorrected: 0.3, bestCorrected: -0.1, pinhole: 0, nearUncorrected: 0.2 },
      OS: { uncorrected: 0.4, bestCorrected: -0.1, pinhole: 0, nearUncorrected: 0.2 },
    },
    // Mixed with-the-rule astigmatism: one meridian slightly hyperopic, the other myopic, SE near plano.
    refraction: {
      OD: { sphere: 0.75, cylinder: -2.0, axis: 180 },
      OS: { sphere: 0.5, cylinder: -2.25, axis: 5 },
    },
    // Corneal cylinder a little above the refractive cylinder (Javal: the lens adds ~0.50 D against the rule).
    keratometry: {
      OD: { k1: 42.5, k2: 44.75, axisK1: 180, mires: 'regular' },
      OS: { k1: 42.5, k2: 45.0, axisK1: 5, mires: 'regular' },
    },
    external: { squinting: true },
  }),
  essentialTests: ['visual-acuity', 'retinoscopy', 'keratometry'],
  helpfulTests: ['pinhole', 'phoropter', 'slit-lamp', 'ophthalmoscopy', 'cover-test', 'pupils'],
  diagnosis: 'astigmatism',
  differentials: ['keratoconus', 'myopia', 'hyperopia', 'amblyopia'],
  urgency: 'routine',
  management:
    'Prescribe the full correction for full-time wear: OD +0.75 −2.00 × 180, OS +0.50 −2.25 × 005, refined with the Jackson cross-cylinder (axis first, then power). Warn her that new cylinder can make the floor tilt or the world look "stretched" for a week or two; with the axes near 180 she will adapt quickly. Toric soft contact lenses are a good option for evenings out. Recheck in two years, sooner if her vision changes, and repeat keratometry or topography if the cylinder ever rises or turns oblique.',
  teachingPoints: [
    'Pinhole lifts both eyes from 20/40–20/50 to 20/20: the blur is optical. "Ghost" letters, smeared lights and blur at every distance are the voice of astigmatism.',
    'Keratometry shows about 2.25–2.50 D of with-the-rule corneal cylinder (steep meridian vertical) on the same axis as the refractive cylinder: the cornea is the source. Javal\'s rule predicts slightly less refractive cylinder because the crystalline lens adds about 0.50 D against the rule.',
    'This is mixed astigmatism: one meridian focuses in front of the retina and one behind, so the spherical equivalent is near plano. No sphere alone can fix it, which is why "myopia" or "hyperopia" is the wrong label.',
    'Regular, orthogonal meridians, K readings under 47 D, regular mires, a crisp retinoscopy reflex and years of stability argue against keratoconus. A scissors reflex, irregular mires or rising oblique cylinder would change that.',
    'Ten years without glasses did not cause amblyopia because she wore them from age six to fifteen, through the sensitive period; significant cylinder left uncorrected in early childhood can cause meridional amblyopia.',
  ],
  redFlags: [
    'Cylinder that rises from visit to visit, turns oblique, or comes with a scissors reflex or distorted mires in a young patient: get topography and think keratoconus.',
  ],
  sources: [
    'https://www.ncbi.nlm.nih.gov/books/NBK582142/',
    'https://pubmed.ncbi.nlm.nih.gov/37552315/',
  ],
};

export default astigmatismGhostedSubtitles;

import { buildFindings, type ClinicalCase } from '@core';

/** Myopic anisometropia found by accident in an adult: both eyes correct to 20/16, so no amblyopia. */
const anisometropiaViewfinder: ClinicalCase = {
  id: 'anisometropia-viewfinder-switch',
  difficulty: 2,
  tags: ['refractive', 'anisometropia', 'incidental', 'aniseikonia'],
  patient: {
    name: 'Rowan MacLeod',
    age: 29,
    sex: 'M',
    occupation: 'Wildlife camera operator for nature documentaries',
    personality: 'Patient, softly spoken, can sit still in a hide for nine hours; slightly alarmed to be the subject for once.',
    avatar: {
      skin: 0,
      hair: 'curly',
      hairColor: '#a4532a',
      irisColor: '#5b7a5a',
      glasses: 'none',
      facialHair: 'beard',
      headwear: 'beanie',
      accessory: 'none',
      outfit: '#4d5b3a',
    },
  },
  chiefComplaint:
    "I was filming a kingfisher, my right eye got tired on the viewfinder, so I swapped to my left, and the whole riverbank turned to soup. I covered each eye in turn and the left is terrible far away. Up close it's fine. Together they seem fine. Have I been half-blind for years without noticing?",
  triageNote: 'Never worn glasses. Drives. Noticed left eye distance blur two weeks ago when covering the right.',
  history: [
    { id: 'school', category: 'ocular-history', q: 'Did you have eye tests as a child? Any lazy eye, patching or glasses?', a: 'Passed every school test. My mum still has the reports: "both eyes 6/6" at ten. Never a patch, never glasses.', relevance: 'key' },
    { id: 'near', category: 'symptoms', q: 'How does the left eye do up close, with the right covered?', a: 'Up close it\'s actually sharp. I can read my phone perfectly with just the left. It\'s only far away that it falls apart.', relevance: 'key' },
    { id: 'onset', category: 'onset', q: 'Could this have been there a long time, or did it come on suddenly?', a: 'No idea. I only found it by accident. My right eye has always been my viewfinder eye, so I might never have looked through the left.', relevance: 'helpful' },
    { id: 'flashes', category: 'symptoms', q: 'Any flashes, new floaters, a shadow or curtain in the left eye?', a: 'None. No pain, no redness either.', relevance: 'helpful' },
    { id: 'driving', category: 'social', q: 'You drive: have you ever had trouble with the number-plate test or at night?', a: 'Never. I drive a Land Rover full of tripods up mountain tracks, mostly at dawn. With both eyes open it all looks normal.', relevance: 'helpful' },
    { id: 'family', category: 'family', q: 'Does anyone in the family wear glasses for distance?', a: 'Mum is short-sighted, quite strongly. Dad only has reading glasses.', relevance: 'helpful' },
    { id: 'health', category: 'medical', q: 'Any diabetes or other health problems, or regular medicines?', a: 'Nothing. I had a check-up for an expedition last year: blood sugar, the lot, all normal.', relevance: 'helpful' },
    { id: 'eye-strain', category: 'symptoms', q: 'Any headaches or tired eyes?', a: 'Not really. Maybe after a long day squinting at a monitor in the edit suite.', relevance: 'neutral' },
    { id: 'viewfinder', category: 'social', q: 'Could years of pressing one eye to a viewfinder have weakened the other one?', a: 'That was my theory. Use it or lose it, like a muscle?', relevance: 'red-herring' },
  ],
  findings: buildFindings(29, {
    va: {
      OD: { uncorrected: 0.2, bestCorrected: -0.1, pinhole: 0, nearUncorrected: 0 },
      OS: { uncorrected: 1.0, bestCorrected: -0.1, pinhole: 0.2, nearUncorrected: 0 },
    },
    refraction: {
      OD: { sphere: -0.5, cylinder: 0, axis: 180 },
      OS: { sphere: -3.25, cylinder: -0.25, axis: 180 },
    },
    // Equal corneal curvature in both eyes: the difference is axial (a longer left eye).
    keratometry: {
      OD: { k1: 43.25, k2: 43.75, axisK1: 180, mires: 'regular' },
      OS: { k1: 43.25, k2: 43.75, axisK1: 180, mires: 'regular' },
    },
  }),
  essentialTests: ['visual-acuity', 'phoropter'],
  helpfulTests: ['pinhole', 'retinoscopy', 'keratometry', 'cover-test', 'slit-lamp', 'ophthalmoscopy', 'pupils'],
  diagnosis: 'anisometropia',
  differentials: ['amblyopia', 'keratoconus', 'cataract', 'astigmatism'],
  urgency: 'routine',
  management:
    'Correct both eyes: OD −0.50 DS, OS −3.25 −0.25 × 180. Contact lenses are the first choice for a difference of nearly 3 D: they avoid the vertical prism of unequal spectacle lenses and are usually the more comfortable option for image size too. If he prefers glasses, trial the full correction in a trial frame and let him walk around before ordering; most adults tolerate it, and a little less minus in the left eye is a fallback if he cannot. Check the left retina carefully (dilated) because it is the longer eye. Recheck in 12 months, sooner with any new flashes or floaters.',
  teachingPoints: [
    'Best-corrected acuity is 20/16 in each eye on the day: that is anisometropia WITHOUT amblyopia. In amblyopia the weaker eye stays below 20/20 even with the right lenses in place.',
    'A spherical-equivalent difference of about 2.9 D with identical K readings means axial anisometropia: the left eye is longer, not more curved.',
    'Myopic anisometropia is the least amblyogenic kind: the myopic eye still gets a sharp image up close. He also passed acuity screening at ten, so the difference developed after the sensitive period.',
    'In spectacles, Prentice\'s rule gives about 3Δ of vertical imbalance when reading 1 cm below the optical centres (vertical meridians −0.50 vs −3.50 D). Image size is less predictable: Knapp\'s law says spectacles should equalise it in purely axial anisometropia, but in practice the stretched retina of the longer eye means contact lenses usually suit better. Contact lenses remove the prism entirely.',
    'Pinhole improves the left eye a lot but not fully at high myopic blur; the phoropter, not the pinhole, is what proves the eye can reach 20/16.',
  ],
  redFlags: [
    'A NEW anisometropia in an adult (rather than one found by accident) needs a cause: a unilateral cataract, keratoconus, diabetes, or a retinal problem.',
    'A difference that does not correct to normal acuity in one eye is not simple anisometropia: check pupils, fundus and media.',
  ],
  sources: [
    'https://www.ncbi.nlm.nih.gov/books/NBK582146/',
    'https://pubmed.ncbi.nlm.nih.gov/30791133/',
  ],
};

export default anisometropiaViewfinder;

import { buildFindings, type ClinicalCase } from '@core';

/** Known intermediate dry AMD converting to wet in the right eye, caught early on the home Amsler grid. */
const wetAmdAmslerFridge: ClinicalCase = {
  id: 'wet-amd-amsler-fridge',
  difficulty: 3,
  tags: ['elderly', 'distortion', 'macula', 'amsler', 'home-monitoring'],
  patient: {
    name: 'Shirin Tehrani',
    age: 79,
    sex: 'F',
    occupation: 'Retired maths teacher and bridge-club treasurer',
    personality: 'Checks her Amsler grid every morning with her tea, exactly as she was told, and keeps a dated log in a squared notebook.',
    avatar: {
      skin: 2, hair: 'bob', hairColor: '#d9d4cc', irisColor: '#3b2618',
      glasses: 'round', facialHair: 'none', headwear: 'none', accessory: 'necklace', outfit: '#0e7490',
    },
  },
  chiefComplaint:
    "Three mornings ago the little grid on my fridge had a dent in it, just up and to the right of the dot, and only with my right eye. I've drawn it for you. Otherwise I see perfectly well; I can still read the bridge scores. I was told here in the spring to come in if the grid ever changed, so here I am.",
  triageNote: 'Known intermediate dry AMD, both eyes, reviewed 8 months ago. Brought her Amsler log.',
  history: [
    { id: 'grid', category: 'symptoms', q: 'Show me exactly what changed on the grid.', a: 'Here in my notebook: the lines bow towards each other, up and to the right of the centre dot. Right eye only. The left eye\'s grid looks the same as every day.', relevance: 'key' },
    { id: 'onset', category: 'onset', q: 'When did it first change, and has it changed since?', a: 'Tuesday it was a dent. This morning it was a dent with a little smudge in it. Every morning since March was perfect, it\'s all in the log.', relevance: 'key' },
    { id: 'known-amd', category: 'ocular-history', q: 'What were you told at your last eye examination?', a: 'Dry macular degeneration in both eyes, "intermediate", with large deposits. I was given the vitamins and the grid, and told this is exactly what to watch for.', relevance: 'key' },
    { id: 'reading', category: 'symptoms', q: 'Has your reading or distance vision changed?', a: 'Reading is perhaps a touch slower: now and then a digit in a number looks as if it has slipped. Faces and television are fine.', relevance: 'helpful' },
    { id: 'medicines', category: 'medications', q: 'Do you take eye vitamins, or any blood thinners?', a: 'The AREDS2 tablets, every day. No blood thinners. A tablet for blood pressure and a statin.', relevance: 'helpful' },
    { id: 'smoking', category: 'social', q: 'Have you ever smoked?', a: 'Never. My late husband did, for forty years, indoors.', relevance: 'helpful' },
    { id: 'diabetes', category: 'medical', q: 'Do you have diabetes?', a: 'No. My sugar was normal at the GP in September.', relevance: 'helpful' },
    { id: 'cataract', category: 'ocular-history', q: 'Have you had cataract surgery?', a: 'Both eyes, four years ago. The surgeon said my new lenses are crystal clear.', relevance: 'helpful' },
    { id: 'screens', category: 'social', q: 'Could hours on the bridge app have strained your eyes?', a: 'I play online two hours an evening. My grandson insists the blue light is to blame.', relevance: 'red-herring' },
  ],
  findings: buildFindings(79, {
    va: {
      OD: { uncorrected: 0.3, bestCorrected: 0.2, pinhole: 0.2, nearUncorrected: 0.9 },
      OS: { uncorrected: 0.2, bestCorrected: 0.1, pinhole: 0.1, nearUncorrected: 0.8 },
    },
    refraction: {
      OD: { sphere: -0.25, cylinder: -0.75, axis: 85, add: 2.5 },
      OS: { sphere: 0.25, cylinder: -0.5, axis: 95, add: 2.5 },
    },
    anterior: {
      OD: { lens: ['iol'], lensGrade: 0 },
      OS: { lens: ['iol'], lensGrade: 0 },
    },
    // Small, paracentral distortion (superotemporal field, right eye) and no scotoma yet: an early membrane.
    amsler: {
      OD: { result: 'metamorphopsia', center: { x: 2, y: 2 }, radius: 3 },
      OS: { result: 'normal' },
    },
    posterior: {
      OD: {
        lesions: [
          { type: 'subretinal-hemorrhage', zone: 'macula', density: 1 },
          { type: 'macular-edema', zone: 'macula', density: 2 },
          { type: 'drusen-large', zone: 'macula', density: 3 },
          { type: 'pigment-clumping', zone: 'macula', density: 1 },
        ],
      },
      OS: {
        lesions: [
          { type: 'drusen-large', zone: 'macula', density: 3 },
          { type: 'drusen-small', zone: 'macula', density: 2 },
          { type: 'pigment-clumping', zone: 'macula', density: 1 },
        ],
      },
    },
  }),
  essentialTests: ['amsler', 'ophthalmoscopy', 'visual-acuity'],
  helpfulTests: ['pinhole', 'pupils', 'slit-lamp', 'phoropter', 'tonometry'],
  diagnosis: 'wet-amd',
  differentials: ['dry-amd', 'cataract', 'brvo', 'central-serous'],
  urgency: 'urgent',
  management:
    'Early neovascular (wet) AMD in the right eye of a patient with known intermediate dry AMD: new metamorphopsia on her home Amsler grid, with fluid and a small subretinal haemorrhage beside large drusen, and acuity still 20/32. Phone the retina service today: she should be seen within 24–48 hours for OCT and, if confirmed, intravitreal anti-VEGF. Starting while acuity is still this good gives the best long-term vision. Continue AREDS2 and the daily grid for the left eye, which remains intermediate dry AMD, and tell her that her log is the reason this was caught early.',
  teachingPoints: [
    'A NEW Amsler change in a known dry-AMD eye is wet AMD until OCT proves otherwise, even with good acuity: here 20/32 and a small dent, not a dramatic grey patch.',
    'The fundus signs can be small: a little fluid and a fleck of subretinal blood at the edge of large drusen. Dry AMD has neither fluid nor blood. A three-day-old change on her grid tells you to look hard.',
    'Anti-VEGF results follow the starting acuity: people who start treatment at 20/32 keep far more reading vision than those who start at 20/200. That is why home monitoring is worth teaching.',
    'Her lenses are clear implants, so cataract cannot explain new distortion. Central serous is a disease of younger, stressed adults with a clear serous blister; a BRVO would show flame haemorrhages in a sector along one vein.',
    'Once one eye has converted, the fellow eye with large drusen is at high risk of converting too: keep the daily grid going for the left eye and review it at every injection visit.',
  ],
  redFlags: ['New metamorphopsia in a known dry-AMD eye', 'Subretinal haemorrhage', 'Fellow eye with large drusen'],
  sources: [
    'https://eyewiki.aao.org/Age-Related_Macular_Degeneration',
    'https://www.nei.nih.gov/learn-about-eye-health/eye-conditions-and-diseases/age-related-macular-degeneration',
  ],
};

export default wetAmdAmslerFridge;

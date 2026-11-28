import { buildFindings, type ClinicalCase } from '@core';

/** First attack of acute anterior uveitis in a young woman with Crohn's disease, who also wears contact lenses. */
const uveitisIbdCase: ClinicalCase = {
  id: 'ant-uveitis-ceramicist',
  difficulty: 3,
  tags: ['red-eye', 'painful', 'photophobia', 'inflammatory', 'systemic', 'contact-lens'],
  patient: {
    name: 'Inès Laurent',
    age: 27,
    sex: 'F',
    occupation: 'Ceramic artist who runs evening pottery classes',
    personality: 'Clay under her nails, and an apology for it before you have even noticed.',
    avatar: {
      skin: 1, hair: 'bob', hairColor: '#2e211a', irisColor: '#6b4a2b',
      accessory: 'necklace', outfit: '#c56a3c',
    },
  },
  chiefComplaint:
    "My left eye has gone red around the iris and it aches, and light is unbearable — I've been squinting at everything since yesterday. I took my contact lens out straight away, but it hasn't helped.",
  history: [
    { id: 'onset', category: 'onset', q: 'When did it start, and in which eye?', a: 'Yesterday morning, only the left. Worse today than yesterday.', relevance: 'key' },
    { id: 'light', category: 'symptoms', q: 'How does light affect it?', a: 'Light is the worst part. Even the lamp over my wheel hurts, and the eye aches more when I read.', relevance: 'key' },
    { id: 'bowel', category: 'medical', q: 'Any medical conditions?', a: 'Crohn’s disease since I was twenty-two, on azathioprine. It’s been quiet for a year, my tummy is fine at the moment.', relevance: 'key' },
    { id: 'cl', category: 'ocular-history', q: 'Tell me about your contact lenses.', a: 'Monthly soft lenses, about ten hours a day. I never sleep or shower in them, and I took them out the moment this started.', relevance: 'key' },
    { id: 'discharge', category: 'symptoms', q: 'Any discharge, or a feeling of something in the eye?', a: 'No discharge, it just waters. It’s an ache, not a scratch.', relevance: 'helpful' },
    { id: 'previous', category: 'ocular-history', q: 'Ever had anything like this before?', a: 'Never. My eyes have always been boring.', relevance: 'helpful' },
    { id: 'joints', category: 'medical', q: 'Any back stiffness or painful joints?', a: 'My knees ache when the Crohn’s flares. No back trouble.', relevance: 'helpful' },
    { id: 'aac', category: 'symptoms', q: 'Any halos around lights, headache or nausea?', a: 'No halos and no nausea. Just this ache in the eye.', relevance: 'helpful' },
    { id: 'glaze', category: 'social', q: 'Could anything have splashed into the eye at the studio?', a: 'I wear goggles when I mix glazes, and nothing splashed.', relevance: 'red-herring' },
  ],
  findings: buildFindings(27, {
    va: {
      OD: { uncorrected: 0.6, bestCorrected: 0.0, pinhole: 0.1 },
      OS: { uncorrected: 0.7, bestCorrected: 0.2, pinhole: 0.3 },
    },
    refraction: {
      OD: { sphere: -1.5, cylinder: 0, axis: 180 },
      OS: { sphere: -1.5, cylinder: 0, axis: 180 },
    },
    // Seen early: the pupil is small and sluggish but still round, before synechiae have formed.
    pupils: {
      sizeLightMm: { OS: 2 },
      sizeDarkMm: { OS: 4 },
      reactivity: { OS: 'sluggish' },
    },
    anterior: {
      OS: {
        conjunctiva: ['ciliary-flush'],
        cornea: ['keratic-precipitates'],
        anteriorChamber: { cells: 2, flare: 2 },
      },
    },
    iop: { OD: 14, OS: 10 },
    external: { redEye: ['OS'], tearing: ['OS'], photophobia: true, squinting: true },
  }),
  essentialTests: ['slit-lamp', 'pupils'],
  helpfulTests: ['fluorescein', 'tonometry', 'visual-acuity', 'pinhole', 'ophthalmoscopy'],
  diagnosis: 'anterior-uveitis',
  differentials: ['microbial-keratitis', 'episcleritis', 'corneal-abrasion', 'acute-angle-closure'],
  urgency: 'urgent',
  management:
    'Treat or refer the same day: prednisolone acetate 1% every hour while awake and cyclopentolate 1% three times a day to ease the pain and keep the pupil from sticking, then a slow taper over several weeks with pressure checks. No contact lenses until the eye is quiet and the drops have stopped. Review within a week, dilate to check the vitreous and retina, and let her gastroenterologist know: uveitis is an extra-intestinal feature of Crohn’s disease, and recurrent attacks may change her systemic treatment. Arrange HLA-B27 testing.',
  teachingPoints: [
    'A painful red eye in a contact lens wearer is microbial keratitis until the cornea says otherwise: here it is clear, with no infiltrate and no fluorescein staining, so the cells and flare in the chamber make it uveitis.',
    'Inflammatory bowel disease causes both episcleritis and anterior uveitis. Episcleritis is sectoral, mildly uncomfortable and quiet in the chamber, and tends to follow bowel activity; uveitis gives ciliary flush, photophobia, cells and flare, and can strike while the bowel is calm.',
    'Seen early, the pupil is small and sluggish but still round: a cycloplegic now stops posterior synechiae from forming.',
    'Pressure is lower in the inflamed eye (10 vs 14 mmHg) because the ciliary body is producing less aqueous; a high pressure would point to angle closure or a herpetic cause.',
    'Uveitis blurs only mildly. A large drop in vision means look further back, for macular oedema or vitritis.',
  ],
  redFlags: [
    'A white corneal infiltrate in a lens wearer (microbial keratitis).',
    'Hypopyon, vitritis or retinitis.',
    'Raised pressure.',
    'Bilateral, recurrent or granulomatous inflammation: needs a full systemic work-up.',
  ],
  sources: [
    'https://eyewiki.aao.org/Uveitis_Associated_with_Inflammatory_Bowel_Disease',
    'https://eyewiki.aao.org/Acute_Anterior_Uveitis',
  ],
};

export default uveitisIbdCase;

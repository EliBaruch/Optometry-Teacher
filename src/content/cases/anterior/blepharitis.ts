import { buildFindings, type ClinicalCase } from '@core';

/** Chronic anterior (Demodex-pattern) blepharitis: worst in the morning, at the lash roots, not the tear film. */
const blepharitisCase: ClinicalCase = {
  id: 'ant-blepharitis-florist',
  difficulty: 1,
  tags: ['lids', 'ocular-surface', 'chronic', 'demodex', 'itch'],
  patient: {
    name: 'Elena Petrova',
    age: 63,
    sex: 'F',
    occupation: 'Florist with her own corner shop',
    personality: 'Talks to her customers about roses, and to her eyelids every morning with a sigh.',
    avatar: {
      skin: 0, hair: 'bob', hairColor: '#c8b8a0', irisColor: '#6a8caf',
      glasses: 'cat-eye', accessory: 'necklace', outfit: '#7a4f8a',
    },
  },
  chiefComplaint:
    "Every morning my eyelids are crusty and itchy, and my lashes have little flakes stuck to them, like dandruff. My eyes feel sandy when I wake up and better by lunchtime. And I keep finding eyelashes on my cheek.",
  history: [
    { id: 'timing', category: 'onset', q: 'When is it at its worst?', a: 'First thing in the morning. Crusty, sticky, burning lids. By lunch I can live with it. It has come and gone for about two years, and this winter is the worst yet.', relevance: 'key' },
    { id: 'itch-where', category: 'symptoms', q: 'Where exactly is the itch?', a: 'Right along the edges of the lids, where the lashes grow. Not the eyeball itself.', relevance: 'key' },
    { id: 'lashes', category: 'symptoms', q: 'Have you noticed any change in your lashes?', a: "They're thinning. I find them on my pillow and my cheek, and there are flaky bits stuck at the roots.", relevance: 'key' },
    { id: 'discharge', category: 'symptoms', q: 'Any sticky or coloured discharge?', a: 'No pus. Just dry crusts on the lashes that I pick off in the shower.', relevance: 'helpful' },
    { id: 'both', category: 'onset', q: 'One eye or both?', a: 'Both, equally. Always both.', relevance: 'helpful' },
    { id: 'skin', category: 'medical', q: 'Any skin problems — dandruff, facial flushing, rosacea?', a: "Dandruff, yes, every winter. My cheeks don't flush.", relevance: 'helpful' },
    { id: 'cl', category: 'ocular-history', q: 'Contact lenses or eye surgery?', a: 'Never. Just readers from the chemist.', relevance: 'neutral' },
    { id: 'flowers', category: 'social', q: 'Are your eyes worse at work, among the flowers?', a: 'Not really. The lilies make me sneeze now and then, but my eyelids are just as bad on Sundays when the shop is shut.', relevance: 'red-herring' },
    { id: 'meds', category: 'medications', q: 'Do you take any regular medicines?', a: 'A statin for cholesterol. Nothing for the eyes yet — I tried baby shampoo once and it stung.', relevance: 'neutral' },
  ],
  findings: buildFindings(63, {
    // Lash-root scurf and collarettes on both lids; conjunctiva quiet, tear film still stable, no staining.
    anterior: {
      OD: { lids: ['anterior-blepharitis'], tbutSec: 11 },
      OS: { lids: ['anterior-blepharitis'], tbutSec: 11 },
    },
  }),
  essentialTests: ['slit-lamp'],
  helpfulTests: ['visual-acuity', 'fluorescein'],
  diagnosis: 'blepharitis',
  differentials: ['dry-eye', 'allergic-conjunctivitis', 'bacterial-conjunctivitis', 'chalazion'],
  urgency: 'routine',
  management:
    'Explain that this is chronic and is controlled rather than cured, rather like dandruff of the lids. Daily lid hygiene: a warm compress for 5–10 minutes, then clean the lid margins with a lid wipe or hypochlorous acid spray, morning and night. The flaky sleeves at the lash roots point to Demodex: where available, lotilaner 0.25% drops twice a day for 6 weeks (or tea-tree-oil lid products), hot-wash pillowcases and towels, and a medicated shampoo for the scalp dandruff. Lubricants as needed. Review in 6–8 weeks; if one lid stays worse, thickens or loses lashes in one spot, refer for biopsy.',
  teachingPoints: [
    'Blepharitis is worst in the morning (crusts, sticky burning lids); evaporative dry eye is worst at the end of the day. The timing alone sorts many patients.',
    'Look at the lash roots: scaly scurf and cylindrical "collarettes" (sleeves) hugging the lash base mean Demodex mites.',
    'Itch along the lid margin is blepharitis; itch of the eye itself with papillae and chemosis is allergy. Her conjunctiva is white and quiet.',
    'No purulent discharge and a white conjunctiva rule out bacterial conjunctivitis; a normal tear break-up time and no staining mean the tear film is still coping.',
    'It is chronic: daily lid hygiene is the treatment, and stopping it brings the symptoms back.',
  ],
  redFlags: [
    'Unilateral, treatment-resistant blepharitis, lid thickening or focal lash loss (madarosis): consider sebaceous gland carcinoma and biopsy.',
    'Corneal infiltrates or vessels at the margin (marginal keratitis, blepharokeratoconjunctivitis).',
  ],
  sources: [
    'https://eyewiki.aao.org/Blepharitis',
    'https://pubmed.ncbi.nlm.nih.gov/37285925/',
    'https://www.merckmanuals.com/professional/eye-disorders/eyelid-and-lacrimal-disorders/blepharitis',
  ],
};

export default blepharitisCase;

import { buildFindings, type ClinicalCase } from '@core';

/** Recurrent simple sectoral episcleritis — benign, but ask the questions that would make it scleritis or uveitis. */
const episcleritisCase: ClinicalCase = {
  id: 'ant-episcleritis-pilates',
  difficulty: 2,
  tags: ['red-eye', 'sectoral', 'inflammatory', 'recurrent'],
  patient: {
    name: 'Rosa Delgado',
    age: 35,
    sex: 'F',
    occupation: 'Pilates instructor',
    personality: 'Breathes slowly through everything, your questions included; mildly put out that her eye has spoiled her calm.',
    avatar: {
      skin: 2, hair: 'long', hairColor: '#3a2418', irisColor: '#4a2e1c',
      accessory: 'earrings', outfit: '#3aa39a',
    },
  },
  chiefComplaint:
    "Since yesterday there's an angry red patch on the white of my left eye, on the outer side. It aches a little and feels tender if I press on the lid, but I can see perfectly and there's no gunk at all.",
  history: [
    { id: 'onset', category: 'onset', q: 'When did it start, and is it just the one eye?', a: 'Yesterday morning, only the left. It came up over a few hours.', relevance: 'key' },
    { id: 'pain', category: 'symptoms', q: 'How bad is the pain? Does it wake you at night?', a: 'Two out of ten. A dull ache, a bit tender. I slept fine.', relevance: 'key' },
    { id: 'vision-light', category: 'symptoms', q: 'Any blurred vision or sensitivity to light?', a: 'None. I taught three classes today under the studio lights.', relevance: 'key' },
    { id: 'discharge', category: 'symptoms', q: 'Any discharge, stickiness or itch?', a: 'Not a drop. Maybe a little watery. No itch.', relevance: 'key' },
    { id: 'previous', category: 'ocular-history', q: 'Has this happened before?', a: 'Two years ago in the right eye, the same kind of patch. It went away on its own in about three weeks.', relevance: 'helpful' },
    { id: 'systemic', category: 'medical', q: 'Any joint pain, bowel problems, skin rashes or gout?', a: "Knuckles fine, tummy fine, skin fine.", relevance: 'helpful' },
    { id: 'cold', category: 'medical', q: 'Any recent cold, or contact with anyone with red eyes?', a: 'No colds, and none of my clients has turned up with a red eye.', relevance: 'helpful' },
    { id: 'trauma', category: 'ocular-history', q: 'Any injury, contact lenses or rubbing?', a: 'No lenses, no knocks.', relevance: 'neutral' },
    { id: 'diet', category: 'social', q: 'Are you on any special diet?', a: 'Mostly plant-based. And far too much matcha.', relevance: 'red-herring' },
  ],
  findings: buildFindings(35, {
    // Temporal sector of salmon-pink episcleral injection, left eye; cornea clear, chamber quiet, pupils and IOP normal.
    anterior: { OS: { conjunctiva: ['sectoral-injection'] } },
    external: { redEye: ['OS'] },
  }),
  essentialTests: ['slit-lamp'],
  helpfulTests: ['visual-acuity', 'pupils', 'tonometry', 'fluorescein'],
  diagnosis: 'episcleritis',
  differentials: ['anterior-uveitis', 'viral-conjunctivitis', 'bacterial-conjunctivitis', 'subconjunctival-hemorrhage', 'pinguecula'],
  urgency: 'routine',
  management:
    'Reassure: episcleritis is benign and self-limiting, usually settling within 1–3 weeks. Cool compresses and chilled preservative-free lubricants several times a day; if it is bothersome, a short course of an oral NSAID (e.g. ibuprofen with food) or a mild topical steroid from a prescriber, with a pressure check. She should come back promptly if the pain turns deep and boring, wakes her at night, the eye takes on a dark violet hue, or her vision blurs, because that suggests scleritis. As this is her second episode, let her GP know so systemic inflammatory disease is kept in mind, and work it up if it keeps recurring.',
  teachingPoints: [
    'Episcleritis: a sector of salmon-pink redness with mild ache and tenderness, normal vision, no discharge and a quiet anterior chamber.',
    'The engorged episcleral vessels blanch 10–15 minutes after a drop of 2.5% phenylephrine and move over the sclera with a cotton bud; in scleritis the deep scleral vessels do neither.',
    'Scleritis is the look-alike to fear: severe, boring pain that wakes the patient, a violaceous hue and marked tenderness. Refer urgently.',
    'No photophobia, a normal pupil and no cells or flare separate it from anterior uveitis; no discharge or follicles from conjunctivitis; engorged vessels rather than flat blood from a subconjunctival haemorrhage.',
    'Recurrent episodes: ask about rheumatoid arthritis, inflammatory bowel disease, rosacea and gout.',
  ],
  redFlags: [
    'Severe, boring pain that wakes the patient, violaceous redness or scleral tenderness (scleritis): urgent referral.',
    'Reduced vision, photophobia or anterior chamber cells (uveitis, or scleritis with keratitis).',
  ],
  sources: [
    'https://eyewiki.aao.org/Episcleritis',
    'https://pubmed.ncbi.nlm.nih.gov/11024419/',
    'https://www.merckmanuals.com/professional/eye-disorders/conjunctival-and-scleral-disorders/episcleritis',
  ],
};

export default episcleritisCase;

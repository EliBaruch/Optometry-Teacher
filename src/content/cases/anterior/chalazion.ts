import { buildFindings, type ClinicalCase } from '@core';

/** A quiet, firm tarsal lump left behind after a stye settled — antibiotics were never going to touch it. */
const chalazionCase: ClinicalCase = {
  id: 'ant-chalazion-radio-host',
  difficulty: 1,
  tags: ['lids', 'lid-lump', 'painless', 'chronic'],
  patient: {
    name: 'Arjun Nair',
    age: 38,
    sex: 'M',
    occupation: 'Breakfast-show radio presenter',
    personality: 'Fills every silence with a jingle; secretly worried the lump shows on the studio webcam.',
    avatar: {
      skin: 3, hair: 'short', hairColor: '#1c1410', irisColor: '#2e1c10',
      facialHair: 'stubble', outfit: '#2f6f8f',
    },
  },
  chiefComplaint:
    "There's a hard little pea in my right upper eyelid. It's been there about five weeks. It doesn't hurt at all, but it won't go away, and now it shows on the studio webcam.",
  history: [
    { id: 'onset', category: 'onset', q: 'How did it start?', a: 'About five weeks ago it was a bit sore and pink for a few days, like a stye. Then the soreness went and this firm lump stayed.', relevance: 'key' },
    { id: 'pain', category: 'symptoms', q: 'Is it painful or tender now?', a: "Not at all. I can press on it and feel nothing. It just sits there.", relevance: 'key' },
    { id: 'previous', category: 'ocular-history', q: 'Have you had lid lumps before — in the same spot?', a: 'Never. This is my first.', relevance: 'key' },
    { id: 'size', category: 'symptoms', q: 'Has it changed in size?', a: 'It grew a little in the first couple of weeks and has stayed the same since. About pea-sized.', relevance: 'helpful' },
    { id: 'vision', category: 'symptoms', q: 'Any blur or change in your vision?', a: "No, everything's sharp.", relevance: 'helpful' },
    { id: 'treatment', category: 'medications', q: 'Have you tried anything for it?', a: 'Antibiotic drops from the pharmacy for a week. They did nothing.', relevance: 'helpful' },
    { id: 'lids', category: 'symptoms', q: 'Do your eyelids get crusty or sore in general?', a: 'Not really. A bit gritty after the 4 a.m. alarm, sometimes.', relevance: 'neutral' },
    { id: 'systemic', category: 'medical', q: 'Any skin problems such as rosacea, or diabetes?', a: 'No, healthy as a horse — apart from the hours.', relevance: 'neutral' },
    { id: 'caffeine', category: 'social', q: 'How much coffee do you drink?', a: 'Five espressos before nine. Is that bad?', relevance: 'red-herring' },
  ],
  findings: buildFindings(38, {
    // Firm, non-tender nodule in the right upper tarsus, set back from the margin; no redness, eye quiet.
    anterior: { OD: { lids: ['chalazion'] } },
  }),
  essentialTests: ['slit-lamp'],
  helpfulTests: ['visual-acuity'],
  diagnosis: 'chalazion',
  differentials: ['hordeolum', 'blepharitis', 'bacterial-conjunctivitis', 'herpes-zoster-ophthalmicus'],
  urgency: 'routine',
  management:
    'Reassure: this is a blocked, sterile meibomian gland, not an infection, which is why the antibiotic drops did nothing. Warm compresses for 10 minutes 3–4 times a day with firm massage toward the lid margin, plus daily lid hygiene, for 4–6 weeks; most shrink. If it persists or bothers him, refer routinely to an ophthalmologist for incision and curettage or an intralesional steroid injection. Any recurrence in the same spot needs a biopsy.',
  teachingPoints: [
    'A firm, painless, quiet nodule within the tarsus that grew over weeks is a chalazion; a hot, tender lump pointing at the lash line is a hordeolum.',
    'Many chalazia start as a stye: the infection settles and the blocked gland leaves a sterile lipogranuloma behind.',
    'Antibiotics do not shrink a chalazion. Heat, massage and time do, and incision and curettage or a steroid injection deal with stubborn ones.',
    'A chalazion that recurs in the same place, lash loss over it, or an ulcerated lid lump in an adult must be biopsied to exclude sebaceous gland carcinoma.',
    'A large upper-lid chalazion can press on the cornea and induce astigmatism, so check the vision.',
  ],
  redFlags: [
    'Recurrence in the same spot, lash loss, ulceration, or a lid lump in an older adult (sebaceous gland carcinoma): biopsy.',
    'Spreading redness and swelling with fever (preseptal cellulitis).',
  ],
  sources: [
    'https://eyewiki.aao.org/Chalazion',
    'https://www.merckmanuals.com/professional/eye-disorders/eyelid-and-lacrimal-disorders/chalazion-and-hordeolum-stye',
  ],
};

export default chalazionCase;

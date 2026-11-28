import { buildFindings, type ClinicalCase } from '@core';

/** Acute left Adie tonic pupil: big in the light, light-near dissociation, weak accommodation, nothing else. */
const adiePupilDentalLight: ClinicalCase = {
  id: 'adie-pupil-dental-light',
  difficulty: 3,
  tags: ['anisocoria', 'neuro', 'near-blur', 'pupil'],
  patient: {
    name: 'Oksana Kovalenko',
    age: 34,
    sex: 'F',
    occupation: 'Dental hygienist',
    personality: 'Calm and observant, quietly worried; has already read three alarming websites.',
    avatar: {
      skin: 0,
      hair: 'bun',
      hairColor: '#d8b878',
      irisColor: '#6a8fb0',
      glasses: 'none',
      facialHair: 'none',
      headwear: 'none',
      accessory: 'none',
      outfit: '#5eead4',
    },
  },
  chiefComplaint:
    "Three weeks ago, under the big dental light, my colleague said: \"Oksana, your left pupil is enormous.\" She was right. Since then reading with the left eye is blurry, bright light bothers that eye, and my loupes never feel focused. I don't feel ill. But I read that a big pupil can mean an aneurysm.",
  triageNote: 'Left pupil visibly larger than right in room light. No ptosis noted. Patient well, no headache.',
  history: [
    { id: 'onset', category: 'onset', q: 'When was the big pupil first noticed, and was it there before?', a: 'Three weeks ago. In my sister\'s wedding photos two months ago my pupils are the same. I checked them with a magnifier, very carefully.', relevance: 'key' },
    { id: 'red-flags', category: 'symptoms', q: 'Any headache, droopy eyelid, double vision or pain around the eye?', a: 'No headache, no double vision, nothing drooping. I look in the mirror every morning now. Only the pupil, and the blur up close.', relevance: 'key' },
    { id: 'exposure', category: 'medications', q: 'Have you used any eye drops, travel-sickness patches, inhalers or nebulisers, or handled plants that could get into the eye?', a: 'No drops, no patches. I don\'t have asthma. At work we use nothing that dilates. I live in a flat, my only plant is a cactus.', relevance: 'key' },
    { id: 'near', category: 'symptoms', q: 'Tell me about the blur: is it far away, up close, or both?', a: 'Far is perfect. Close, with the left eye alone, the letters are soft and take a long time to come sharp. Then when I look up, the far takes a moment to clear.', relevance: 'key' },
    { id: 'light', category: 'symptoms', q: 'How does that eye cope with bright light?', a: 'It feels dazzled. Outside I wear sunglasses even in winter, and the dental light is the worst.', relevance: 'helpful' },
    { id: 'illness', category: 'medical', q: 'Have you been unwell recently?', a: 'Five or six weeks ago I had a heavy flu, a week in bed with a fever. Otherwise I am never sick.', relevance: 'helpful' },
    { id: 'health', category: 'medical', q: 'Any diabetes, high blood pressure or other conditions, or regular medicines?', a: 'Nothing. Only vitamin D in winter.', relevance: 'neutral' },
    { id: 'reflexes', category: 'medical', q: 'Has anyone tested your knee or ankle reflexes recently?', a: 'Funny you ask. At a physio session for my back they couldn\'t get a knee reflex. They said "some people just don\'t have strong ones".', relevance: 'helpful' },
    { id: 'curing-light', category: 'social', q: 'Could the blue curing light you use at work have damaged the pupil?', a: 'This is what I thought first! I always wear the orange shield glasses, but maybe once I forgot?', relevance: 'red-herring' },
  ],
  findings: buildFindings(34, {
    va: {
      OD: { uncorrected: 0, bestCorrected: -0.1, pinhole: 0, nearUncorrected: 0 },
      OS: { uncorrected: 0, bestCorrected: -0.1, pinhole: 0, nearUncorrected: 0.4 },
    },
    pupils: {
      sizeLightMm: { OD: 3, OS: 6 },
      sizeDarkMm: { OD: 6, OS: 6.5 },
      reactivity: { OD: 'brisk', OS: 'tonic' },
      rapd: 'none',
      nearResponse: 'light-near-dissociation',
      shape: { OD: 'round', OS: 'irregular' },
    },
    // Ciliary-muscle palsy on the same side: the reason for her near blur.
    accommodation: { amplitudeD: { OD: 8.25, OS: 3 } },
  }),
  essentialTests: ['pupils', 'motility'],
  helpfulTests: ['visual-acuity', 'convergence', 'slit-lamp', 'cover-test', 'phoropter', 'ophthalmoscopy'],
  diagnosis: 'adie-pupil',
  differentials: ['cn3-palsy', 'horner-syndrome', 'healthy-eyes', 'anterior-uveitis'],
  urgency: 'routine',
  management:
    'Once you have shown no ptosis, full eye movements and no headache, this is not an emergency. Confirm with dilute pilocarpine 0.1% in both eyes: the tonic pupil constricts (denervation supersensitivity) while the normal one barely changes. Reassure her that it is benign. Help the near blur with a reading lens for the left eye (about +1.50 to +2.00) and the glare with tinted lenses. Ask her GP to check her tendon reflexes (Holmes-Adie syndrome). Review in 3–6 months, and tell her to come back the same day if a droopy lid, double vision or headache appears.',
  teachingPoints: [
    'Anisocoria greater in the LIGHT (3 mm in light, 0.5 mm in the dark) means the big pupil is the abnormal one: a parasympathetic problem.',
    'Light-near dissociation is the signature: a poor, slow, segmental light reaction, but a slow and sustained constriction to a near target, then very slow redilation. At the slit lamp the pupil margin may be irregular, with sector palsy and worm-like (vermiform) movements.',
    'The same ciliary-ganglion damage weakens accommodation: 3 D in the left eye against 8.25 D in the right explains why reading with that eye is blurry and slow to focus.',
    'A third-nerve palsy that dilates the pupil comes with ptosis, a motility deficit and usually headache: always check lids and motility before calling a big pupil benign. Horner gives a SMALL pupil with anisocoria greater in the dark; physiological anisocoria is under 1 mm and equal in light and dark.',
    'If even 1% pilocarpine fails to constrict a big pupil, think pharmacological blockade (scopolamine patches, nebulised ipratropium, plants such as angel\'s trumpet), not Adie.',
  ],
  redFlags: [
    'A dilated pupil with ptosis, double vision, a motility deficit or headache is a third-nerve palsy until imaged: emergency.',
    'Light-near dissociation in BOTH eyes calls for a different work-up (syphilis serology, diabetes, dorsal midbrain lesion).',
  ],
  sources: [
    'https://eyewiki.aao.org/Adie_Pupil',
    'https://pubmed.ncbi.nlm.nih.gov/613531/',
  ],
};

export default adiePupilDentalLight;

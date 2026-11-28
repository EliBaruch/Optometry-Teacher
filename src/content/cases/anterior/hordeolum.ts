import { buildFindings, type ClinicalCase } from '@core';

/** Acute external hordeolum: hot, tender and pointing at the lash line — check it has not spread to the orbit. */
const hordeolumCase: ClinicalCase = {
  id: 'ant-hordeolum-makeup-artist',
  difficulty: 1,
  tags: ['lids', 'lid-lump', 'painful', 'infection', 'acute'],
  patient: {
    name: 'Zara Mitchell',
    age: 26,
    sex: 'F',
    occupation: 'Theatre make-up artist',
    personality: 'Can paint a convincing black eye in four minutes; mortified to be the one with the swollen lid.',
    avatar: {
      skin: 4, hair: 'ponytail', hairColor: '#2a1a12', irisColor: '#3a2414',
      accessory: 'earrings', outfit: '#d95f43',
    },
  },
  chiefComplaint:
    "A painful red bump came up on the edge of my left upper eyelid two days ago. It throbs, it's sore to touch, and this morning there's a little yellow head on it. I can't do anyone's make-up looking like this.",
  history: [
    { id: 'onset', category: 'onset', q: 'When did it start?', a: 'Two days ago. First just a sore spot by my lashes, then it swelled up fast.', relevance: 'key' },
    { id: 'pain', category: 'symptoms', q: 'Is it painful or tender?', a: 'It throbs like a bruise and stings if I touch it. Even blinking pulls on it.', relevance: 'key' },
    { id: 'vision-motility', category: 'symptoms', q: 'Any change in your vision, or pain when you move your eyes?', a: "My vision is fine, and moving my eyes doesn't hurt. It's only the lid.", relevance: 'key' },
    { id: 'systemic', category: 'medical', q: 'Any fever, or swelling spreading across the lid or onto the cheek?', a: 'No fever. The swelling is just around the bump; the rest of the lid looks normal.', relevance: 'key' },
    { id: 'makeup', category: 'social', q: 'Tell me about your eye make-up — whose do you use, and how old is it?', a: "Testers from the kit, mostly. My own mascara is… let's say vintage. And after a late show I fall asleep in it.", relevance: 'helpful' },
    { id: 'previous', category: 'ocular-history', q: 'Have you had styes or lid lumps before?', a: 'One when I was a teenager. Nothing since.', relevance: 'helpful' },
    { id: 'squeezed', category: 'medications', q: 'Have you tried squeezing it, or taken anything for it?', a: 'I wanted to pop it, but my mum said absolutely not. Just ibuprofen.', relevance: 'helpful' },
    { id: 'cl', category: 'ocular-history', q: 'Do you wear contact lenses?', a: 'Coloured ones for parties now and then. Not since this started.', relevance: 'neutral' },
    { id: 'fhx', category: 'family', q: 'Any eye conditions in the family?', a: 'My grandad had his cataracts done.', relevance: 'red-herring' },
  ],
  findings: buildFindings(26, {
    // External stye on the left upper lid margin; the eye itself, vision, pupils and movements are normal.
    anterior: { OS: { lids: ['hordeolum'] } },
  }),
  essentialTests: ['slit-lamp'],
  helpfulTests: ['visual-acuity', 'motility', 'pupils'],
  diagnosis: 'hordeolum',
  differentials: ['chalazion', 'blepharitis', 'bacterial-conjunctivitis', 'herpes-zoster-ophthalmicus'],
  urgency: 'routine',
  management:
    'Warm compresses for 10–15 minutes 3–4 times a day with gentle lid massage, plus lid hygiene; most styes point and drain on their own within 1–2 weeks. Do not squeeze or prick it. A localised stye needs no antibiotics (a topical antibiotic ointment is optional once it drains). Throw out the old mascara, no eye make-up or contact lenses until it settles, and single-use applicators at work. Come back the same day if the swelling spreads across the lid, or with fever, pain on eye movement, double vision or blurred vision. If a firm, painless lump is left after a few weeks, it has become a chalazion.',
  teachingPoints: [
    'Acute, tender, red and pointing at the lash line with a yellow head: a stye is an infected lid gland, usually Staphylococcus aureus.',
    'A chalazion is the opposite: firm, painless and quiet, sitting in the tarsus away from the margin, and it grows over weeks.',
    'Check vision, pupils and eye movements: in a stye they are normal. Pain on eye movement, restricted motility, proptosis, reduced vision or an RAPD means orbital cellulitis, an emergency.',
    'Diffuse lid swelling with fever is preseptal cellulitis and needs oral antibiotics; a localised stye does not.',
    'Old, shared make-up and sleeping in mascara are classic triggers: change the habits or it comes back.',
  ],
  redFlags: [
    'Redness and swelling spreading across the lid, or fever (preseptal cellulitis).',
    'Pain on eye movement, proptosis, restricted motility, reduced vision or an RAPD (orbital cellulitis): emergency department.',
  ],
  sources: [
    'https://eyewiki.aao.org/Stye',
    'https://www.merckmanuals.com/professional/eye-disorders/eyelid-and-lacrimal-disorders/chalazion-and-hordeolum-stye',
    'https://pubmed.ncbi.nlm.nih.gov/28068454/',
  ],
};

export default hordeolumCase;

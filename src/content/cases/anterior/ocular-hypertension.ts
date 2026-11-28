import { buildFindings, type ClinicalCase } from '@core';

/** Raised pressure, thick corneas, healthy nerves and full fields: ocular hypertension, managed by risk. */
const ohtCase: ClinicalCase = {
  id: 'ant-oht-first-officer',
  difficulty: 3,
  tags: ['glaucoma-suspect', 'iop', 'asymptomatic', 'screening', 'pachymetry'],
  patient: {
    name: 'Theo Papadopoulos',
    age: 44,
    sex: 'M',
    occupation: 'Airline first officer',
    personality: 'Runs his life on checklists and would like this eye business ticked off before his next roster.',
    avatar: {
      skin: 1, hair: 'short', hairColor: '#2a2420', irisColor: '#4b3621',
      outfit: '#24364f',
    },
  },
  chiefComplaint:
    "My aviation medical flagged my eye pressures — the puff machine said 28 and 27. I feel completely fine and my vision is perfect, but the examiner won't sign me off without a proper eye check.",
  triageNote: 'Tech note: central corneal thickness 592 µm OD / 588 µm OS. Non-contact tonometry at the aviation medical last week: 28 / 27 mmHg.',
  history: [
    { id: 'symptoms', category: 'symptoms', q: 'Have you noticed anything wrong with your vision?', a: 'Nothing. 20/20 at every medical.', relevance: 'key' },
    { id: 'fhx', category: 'family', q: 'Is there glaucoma in the family?', a: 'Not that I know of. My parents are both in their seventies and neither uses eye drops.', relevance: 'key' },
    { id: 'steroids', category: 'medications', q: 'Any steroids — inhalers, nasal sprays, creams, tablets or eye drops?', a: "None. I barely even take a painkiller.", relevance: 'key' },
    { id: 'aac', category: 'symptoms', q: 'Any eye pain, haloes around lights or headaches?', a: 'No. On night flights the runway lights look perfectly normal.', relevance: 'helpful' },
    { id: 'trauma', category: 'ocular-history', q: 'Any injury to either eye, or eye surgery?', a: 'Never. No laser, no contact lenses.', relevance: 'helpful' },
    { id: 'systemic', category: 'medical', q: 'Blood pressure, diabetes, migraine or sleep apnoea?', a: "All clear. They test everything every year.", relevance: 'helpful' },
    { id: 'sleep', category: 'social', q: 'How do you sleep with all the time zones?', a: 'Badly, but I catch up on my days off.', relevance: 'neutral' },
    { id: 'caffeine', category: 'social', q: 'How much coffee do you drink?', a: 'Two cups before a long-haul.', relevance: 'red-herring' },
  ],
  findings: buildFindings(44, {
    iop: { OD: 26, OS: 25 },
    // Small, symmetric, healthy cups with intact ISNT rims; open angles (Van Herick 4 by default); full fields.
    posterior: {
      OD: { disc: { cdr: 0.35, rimThinning: 'none' } },
      OS: { disc: { cdr: 0.35, rimThinning: 'none' } },
    },
  }),
  essentialTests: ['tonometry', 'ophthalmoscopy', 'visual-fields'],
  helpfulTests: ['slit-lamp', 'pupils', 'visual-acuity'],
  diagnosis: 'ocular-hypertension',
  differentials: ['poag', 'normal-tension-glaucoma', 'acute-angle-closure', 'healthy-eyes'],
  urgency: 'routine',
  management:
    'Confirm before labelling: repeat Goldmann at a different time of day, gonioscopy to confirm open angles, and baseline OCT of the nerve fibre layer, disc photographs and a repeat 24-2 field. His thick corneas mean Goldmann probably over-reads by a few mmHg, and with healthy, symmetric discs and full fields his estimated 5-year risk of glaucoma is low (roughly 5% or less on the OHTS model). After a shared discussion, monitoring without treatment is reasonable: review in 4–6 months, then every 6–12 months, and start treatment (a prostaglandin analogue or selective laser trabeculoplasty) if the pressure climbs, the risk rises, or the nerve or field changes. Send the aviation examiner a report: he meets the visual standards.',
  teachingPoints: [
    'Ocular hypertension is pressure consistently above 21 mmHg with open angles, a healthy optic nerve and a full field. It is a risk factor, not a disease.',
    'Always measure corneal thickness: a thick cornea (here about 590 µm) makes Goldmann read high; a thin one makes it read low and is itself a risk factor.',
    'Structure and function must both be normal: symmetric C/D 0.35 with intact ISNT rims and a full field separate OHT from POAG. Normal-tension glaucoma is the reverse — a damaged nerve with normal pressure.',
    'OHTS: treatment roughly halved 5-year conversion to glaucoma (9.5% to 4.4%), so most people with OHT never develop glaucoma. Treat by risk, not by the number alone.',
    'Exclude secondary causes at the slit lamp: pigment dispersion, pseudoexfoliation, steroid use.',
  ],
  redFlags: [
    'Pressure above about 30 mmHg, or a new disc haemorrhage, rim notch or field defect (conversion to glaucoma).',
    'Narrow angles on gonioscopy (angle-closure risk).',
  ],
  sources: [
    'https://eyewiki.aao.org/Ocular_Hypertension',
    'https://pubmed.ncbi.nlm.nih.gov/12049574/',
    'https://pubmed.ncbi.nlm.nih.gov/34383028/',
  ],
};

export default ohtCase;

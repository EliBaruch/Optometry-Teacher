import { buildFindings, type ClinicalCase } from '@core';

/** Asymmetric normal-tension glaucoma with vascular risk factors, found by family screening. */
const ntgCase: ClinicalCase = {
  id: 'ant-ntg-pharmacist',
  difficulty: 4,
  tags: ['glaucoma', 'normal-pressure', 'asymptomatic', 'vascular-risk', 'optic-nerve', 'family-history'],
  patient: {
    name: 'Marta Novak',
    age: 59,
    sex: 'F',
    occupation: 'Hospital pharmacist',
    personality: 'Checks the dose of everything, including the drops nobody has prescribed her yet.',
    avatar: {
      skin: 1, hair: 'bob', hairColor: '#6b5a4e', irisColor: '#5b6a4a',
      glasses: 'half-rim', outfit: '#8a5a7a',
    },
  },
  chiefComplaint:
    "My sister was diagnosed with glaucoma last spring, and her eye doctor said all of us siblings should be checked. I feel fine — my eyes have never given me any trouble. Only the migraines.",
  triageNote: 'Tech note: central corneal thickness 548 µm OD / 545 µm OS. Pressures at two previous eye tests elsewhere: 15–17 mmHg. Seated blood pressure 104/62 mmHg.',
  history: [
    { id: 'fhx', category: 'family', q: "Tell me about your sister's glaucoma.", a: "She's 63. They said her pressures were normal, which confused everyone, but her nerve was damaged. She's on drops now.", relevance: 'key' },
    { id: 'symptoms', category: 'symptoms', q: 'Have you noticed any problem with your vision?', a: 'Honestly, no. Maybe a faint smudge just above the words when I read with my left eye alone, but I put that down to my glasses.', relevance: 'key' },
    { id: 'migraine', category: 'medical', q: 'Tell me about the migraines.', a: 'Since my twenties, with zigzag lights first. Two or three a month.', relevance: 'key' },
    { id: 'raynaud', category: 'medical', q: 'Do your fingers go white or blue in the cold?', a: 'Yes! White as chalk in winter, then they burn bright red. I wear gloves to open the drug fridge at work.', relevance: 'key' },
    { id: 'bp', category: 'medications', q: 'Do you take blood pressure tablets — and when?', a: 'Amlodipine, at bedtime. My GP said night-time dosing is better for the heart.', relevance: 'key' },
    { id: 'steroids', category: 'medications', q: 'Any steroids — inhalers, creams, tablets or eye drops?', a: "None. I'd know — I dispense them.", relevance: 'helpful' },
    { id: 'gca', category: 'medical', q: 'Any scalp tenderness, jaw pain when chewing, or sudden loss of vision?', a: 'No. The headaches are my usual migraines, nothing new.', relevance: 'helpful' },
    { id: 'sleep', category: 'medical', q: 'Do you snore or stop breathing in your sleep?', a: 'My husband says I purr, not snore.', relevance: 'helpful' },
    { id: 'coffee', category: 'social', q: 'How much coffee do you drink?', a: 'Too much, on night shifts.', relevance: 'red-herring' },
  ],
  findings: buildFindings(59, {
    iop: { OD: 16, OS: 15 },
    pupils: { rapd: 'OS', rapdGrade: 1 },
    // Left: inferior rim thinning with a disc haemorrhage -> dense superior arcuate defect near fixation.
    // Right: larger-than-average but healthy cup. Discs pink (no pallor), acuity and colour vision normal.
    posterior: {
      OD: { disc: { cdr: 0.5, rimThinning: 'none' } },
      OS: {
        disc: { cdr: 0.75, rimThinning: 'inferior' },
        lesions: [{ type: 'disc-hemorrhage', zone: 'disc', density: 1 }],
      },
    },
    fields: { OS: 'superior-arcuate' },
    // The arcuate defect reaches within 10° of fixation (superonasal): the "smudge above the words".
    amsler: { OS: { result: 'paracentral-scotoma', center: { x: 3, y: 4 }, radius: 2 } },
  }),
  essentialTests: ['ophthalmoscopy', 'tonometry', 'visual-fields'],
  helpfulTests: ['pupils', 'visual-acuity', 'color-vision', 'slit-lamp', 'amsler'],
  diagnosis: 'normal-tension-glaucoma',
  differentials: ['poag', 'ocular-hypertension', 'pituitary-adenoma', 'giant-cell-arteritis'],
  urgency: 'routine',
  management:
    'Confirm and stage: gonioscopy (open angles), OCT of the nerve fibre layer and macular ganglion cells, disc photographs, a repeat 24-2 plus a 10-2 field for the defect near fixation, and pressure phasing across the day. The picture is typical (pink disc, arcuate defect respecting the horizontal midline, normal acuity and colour vision), so neuroimaging is not needed unless something turns atypical. Refer to a glaucoma service within weeks, aiming for a 30% pressure reduction (to about 10–11 mmHg) with a prostaglandin analogue or selective laser trabeculoplasty. Write to her GP about the bedtime amlodipine and her low blood pressure: a 24-hour blood-pressure profile can reveal night-time dips that starve the nerve.',
  teachingPoints: [
    'Normal-tension glaucoma is glaucomatous cupping and field loss with pressures never above 21 mmHg, confirmed here by normal readings on three occasions and a normal corneal thickness.',
    'Structure matches function: inferior rim thinning with a disc haemorrhage and a mild RAPD in the left eye pair with a dense superior arcuate defect close to fixation, typical of NTG.',
    'Ask about vascular risk: migraine, Raynaud phenomenon, low blood pressure and bedtime antihypertensives (nocturnal hypotension).',
    'Rule out mimics before labelling NTG: pallor out of proportion to cupping, a defect respecting the vertical midline, or reduced acuity or colour vision calls for neuroimaging (compressive lesion); new headache with jaw claudication in an older adult suggests giant cell arteritis.',
    'Pressure still matters: in the Collaborative NTG Study a 30% reduction cut progression from about 35% to 12%.',
  ],
  redFlags: [
    'Pallor greater than cupping, a field defect respecting the vertical midline, or reduced acuity or colour vision (compressive or other optic neuropathy): image.',
    'New headache, scalp tenderness or jaw claudication in an older adult (giant cell arteritis).',
  ],
  sources: [
    'https://eyewiki.aao.org/Normal_Tension_Glaucoma',
    'https://pubmed.ncbi.nlm.nih.gov/9780093/',
  ],
};

export default ntgCase;

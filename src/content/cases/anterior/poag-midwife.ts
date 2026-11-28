import { buildFindings, type ClinicalCase } from '@core';

/** Bilateral, asymmetric POAG found at a routine check: superior rim loss and an inferior arcuate defect, worse on the left. */
const poagMidwifeCase: ClinicalCase = {
  id: 'ant-poag-midwife',
  difficulty: 3,
  tags: ['glaucoma', 'asymptomatic', 'screening', 'myopia', 'optic-nerve'],
  patient: {
    name: 'Carmen Ruiz',
    age: 68,
    sex: 'F',
    occupation: 'Retired midwife',
    personality: 'Delivered half the town in her time, and still asks every young parent in the waiting room how they are sleeping.',
    avatar: {
      skin: 2, hair: 'bob', hairColor: '#cfc8c0', irisColor: '#3e2a1a',
      glasses: 'cat-eye', accessory: 'necklace', outfit: '#2f6f73',
    },
  },
  chiefComplaint:
    "Nothing's wrong, love, I'm just due my two-yearly check — and my varifocals are so scratched I'm seeing the world through a fog of my own making.",
  triageNote: 'Tech note: routine review. Central corneal thickness 552 µm OD / 549 µm OS.',
  history: [
    { id: 'symptoms', category: 'symptoms', q: 'Have you noticed any change in your vision?', a: 'Not a thing, apart from the scratches. I read, I sew, I drive.', relevance: 'key' },
    { id: 'fhx', category: 'family', q: 'Is there any glaucoma in the family?', a: 'Not that I know of. But my parents both died in their early sixties, so who can say?', relevance: 'key' },
    { id: 'steroids', category: 'medications', q: 'Any steroids — inhalers, creams, tablets or drops?', a: 'No. A blood pressure tablet in the evening and a statin, that’s all.', relevance: 'key' },
    { id: 'myopia', category: 'ocular-history', q: 'Have you always been short-sighted?', a: 'Since school. I couldn’t see the blackboard from the second row.', relevance: 'helpful' },
    { id: 'aac', category: 'symptoms', q: 'Any eye pain, coloured halos or headaches?', a: 'None at all.', relevance: 'helpful' },
    { id: 'vascular', category: 'medical', q: 'Any migraines, cold hands, or dizziness when you stand up at night?', a: 'No migraines, hands like a hot-water bottle, and I sleep like a log.', relevance: 'helpful' },
    { id: 'driving', category: 'social', q: 'Do you drive?', a: 'Every day. I do the kindergarten run for my grandchildren.', relevance: 'helpful' },
    { id: 'trauma', category: 'ocular-history', q: 'Any injury to either eye?', a: 'Never.', relevance: 'neutral' },
    { id: 'coffee', category: 'social', q: 'How much coffee do you drink?', a: 'Three strong cups a day. A midwife’s habit.', relevance: 'red-herring' },
  ],
  findings: buildFindings(68, {
    va: {
      OD: { uncorrected: 0.8, bestCorrected: 0.0, pinhole: 0.2, nearUncorrected: 0.2 },
      OS: { uncorrected: 0.9, bestCorrected: 0.0, pinhole: 0.2, nearUncorrected: 0.2 },
    },
    refraction: {
      OD: { sphere: -2.0, cylinder: 0, axis: 180 },
      OS: { sphere: -2.25, cylinder: 0, axis: 180 },
    },
    pupils: { rapd: 'OS', rapdGrade: 1 },
    iop: { OD: 26, OS: 29 },
    posterior: {
      // OS: superior rim lost (ISNT broken) → inferior arcuate. OD: an early inferior notch → superior nasal step.
      OD: { disc: { cdr: 0.65, rimThinning: 'inferior' } },
      OS: { disc: { cdr: 0.8, rimThinning: 'superior' } },
    },
    fields: { OD: 'nasal-step', OS: 'inferior-arcuate' },
  }),
  essentialTests: ['ophthalmoscopy', 'tonometry', 'visual-fields'],
  helpfulTests: ['pupils', 'slit-lamp', 'visual-acuity', 'pinhole', 'phoropter'],
  diagnosis: 'poag',
  differentials: ['ocular-hypertension', 'normal-tension-glaucoma', 'brvo', 'homonymous-hemianopia'],
  urgency: 'routine',
  management:
    'Confirm open angles on gonioscopy, and document the nerves with OCT, disc photographs and a repeat 24-2 field in both eyes. Start a prostaglandin analogue at night in both eyes (or offer selective laser trabeculoplasty), aiming for at least a 25–30% fall in pressure, or refer to a glaucoma service within weeks if that is outside your scope. Update her spectacles, check her binocular field against the driving standard, and advise her children and siblings to have their pressures and discs checked.',
  teachingPoints: [
    'Glaucoma is found, not complained of: whatever the patient came in for, measure the pressure and look at the discs in every adult over 40.',
    'Structure and function must match: the lost superior rim of the left disc gives the inferior arcuate defect, and the early inferior notch on the right gives a superior nasal step. Both respect the horizontal midline.',
    'Bilateral but asymmetric: the worse eye has the bigger cup (0.8 vs 0.65), the higher pressure and the RAPD.',
    'Raised pressure with nerve and field damage is POAG; ocular hypertension has a healthy nerve and field, and normal-tension glaucoma never exceeds 21 mmHg. A branch vein occlusion can leave an arcuate defect too, but its fundus shows haemorrhages, not cupping.',
    'Myopia is a risk factor, and "no family history" from someone whose parents died young is not a negative family history.',
  ],
  redFlags: [
    'A field defect respecting the vertical midline, or pallor greater than cupping (compressive lesion).',
    'Pressure above about 40 mmHg — exclude angle closure or a secondary cause.',
  ],
  sources: [
    'https://eyewiki.aao.org/Primary_Open-Angle_Glaucoma',
    'https://eyewiki.aao.org/Glaucoma_Visual_Field_Defects',
    'https://www.aao.org/education/preferred-practice-pattern/primary-open-angle-glaucoma-ppp',
  ],
};

export default poagMidwifeCase;

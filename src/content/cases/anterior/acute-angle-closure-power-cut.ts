import { buildFindings, type ClinicalCase } from '@core';

/** Acute angle closure after a week of warning halos: a new tricyclic antidepressant, then two hours in the dark. */
const angleClosurePowerCutCase: ClinicalCase = {
  id: 'ant-angle-closure-power-cut',
  difficulty: 4,
  tags: ['red-eye', 'painful', 'sudden-vision-loss', 'glaucoma', 'sight-threatening', 'emergency', 'medication'],
  patient: {
    name: 'Ravi Menon',
    age: 63,
    sex: 'M',
    occupation: 'Fishmonger at the covered market',
    personality: 'Up at four every morning for forty years, and still apologising for being a nuisance.',
    avatar: {
      skin: 3, hair: 'short', hairColor: '#7a746e', irisColor: '#2b1b10',
      facialHair: 'moustache', outfit: '#3f6a8a',
    },
  },
  chiefComplaint:
    "My left eye feels like it's about to burst, and through it I can only see fog. There's a hammer over my left eyebrow and I was sick this morning. It all started when the power went off last night.",
  triageNote: 'Front desk: left eye very red; holding his head and retching in the waiting room. Please see now.',
  history: [
    { id: 'onset', category: 'onset', q: 'When exactly did it start?', a: 'About eight last night. A storm took the power out, and we sat in the dark with a phone torch for two hours.', relevance: 'key' },
    { id: 'halos', category: 'symptoms', q: 'Any coloured rings around lights, or misty vision?', a: 'Rainbow rings round the torch, then the whole eye went foggy.', relevance: 'key' },
    { id: 'prodrome', category: 'ocular-history', q: 'Have you had shorter spells like this before?', a: 'Three or four evenings in the last fortnight, walking the dog: rainbow rings round the streetlights and an ache in that eye. Gone by the morning, so I said nothing.', relevance: 'key' },
    { id: 'meds', category: 'medications', q: 'Have you started any new medicines?', a: 'My GP started amitriptyline at night three weeks ago, for my back and to help me sleep.', relevance: 'key' },
    { id: 'nausea', category: 'symptoms', q: 'Any headache, nausea or vomiting?', a: 'Sick once this morning. The headache sits right over the left eyebrow.', relevance: 'helpful' },
    { id: 'glasses', category: 'ocular-history', q: 'What glasses do you wear?', a: 'Chemist’s readers since forty, and lately I need them for the telly as well.', relevance: 'helpful' },
    { id: 'rash', category: 'symptoms', q: 'Any rash, tingling or burning on your forehead or scalp?', a: 'No rash, no tingling. Only the headache.', relevance: 'helpful' },
    { id: 'gca', category: 'medical', q: 'Does chewing hurt your jaw, or is your scalp tender?', a: 'Chewing is fine and my scalp is fine.', relevance: 'helpful' },
    { id: 'work', category: 'social', q: 'Could anything have got into the eye at work?', a: 'No, nothing went in. I wasn’t even at the stall yesterday.', relevance: 'red-herring' },
  ],
  findings: buildFindings(63, {
    va: {
      // +3.25 / +3.50 with almost no accommodation left at 63: unaided distance is poor in both eyes.
      OD: { uncorrected: 0.9, bestCorrected: 0.0, pinhole: 0.2 },
      OS: { uncorrected: 1.3, bestCorrected: 0.9, pinhole: 1.0 },
    },
    refraction: {
      OD: { sphere: 3.25, cylinder: -0.25, axis: 90 },
      OS: { sphere: 3.5, cylinder: -0.25, axis: 90 },
    },
    pupils: {
      sizeLightMm: { OD: 2.5, OS: 6 },
      sizeDarkMm: { OD: 4.5, OS: 6 },
      reactivity: { OD: 'brisk', OS: 'fixed' },
      shape: { OD: 'round', OS: 'mid-dilated' },
    },
    anterior: {
      OS: {
        conjunctiva: ['diffuse-injection', 'ciliary-flush'],
        cornea: ['edema'],
        anteriorChamber: { depth: 'shallow', vanHerick: 1, cells: 0.5, flare: 1 },
      },
      // The fellow eye is narrow too: occludable, and it needs a prophylactic iridotomy.
      OD: { anteriorChamber: { depth: 'shallow', vanHerick: 2 } },
    },
    redReflex: { OS: 'dull' },
    iop: { OD: 18, OS: 52 },
    posterior: {
      OD: { disc: { cdr: 0.25 } },
      OS: { disc: { cdr: 0.25 } },
    },
    external: { redEye: ['OS'], tearing: ['OS'], photophobia: true },
  }),
  essentialTests: ['tonometry', 'slit-lamp', 'pupils'],
  helpfulTests: ['visual-acuity', 'pinhole', 'ophthalmoscopy'],
  diagnosis: 'acute-angle-closure',
  differentials: ['anterior-uveitis', 'giant-cell-arteritis', 'herpes-zoster-ophthalmicus', 'episcleritis'],
  urgency: 'emergency',
  management:
    'Emergency: same-hour transfer to ophthalmology or eye casualty, and do not dilate. While transfer is arranged, lower the pressure if it is within your scope: topical timolol, an alpha-agonist and a carbonic anhydrase inhibitor, oral acetazolamide 500 mg if there is no contraindication, and pilocarpine 1–2% once the pressure starts to fall. Tell his GP to stop the amitriptyline. Definitive care is laser peripheral iridotomy in the left eye and a prophylactic one in the right, which is narrow too (van Herick grade 2); until then he avoids pupil-dilating medicines: decongestants, antihistamines and other anticholinergics.',
  teachingPoints: [
    'Angle closure often gives warning: evening halos and an ache that are gone by morning, because the pupil constricts in sleep and the angle reopens. Ask every hyperopic older adult about them.',
    'Tricyclic antidepressants such as amitriptyline are anticholinergic: like antihistamines, decongestants and bladder medicines, they dilate the pupil and can close a narrow angle. Dim light (a power cut, a cinema) adds the last push.',
    'The picture: a fixed, mid-dilated pupil, a hazy oedematous cornea, a shallow chamber and a pressure of 52 against 18 in the other eye.',
    'Brow ache with nausea in an older adult also raises giant cell arteritis and the prodrome of zoster, but a fixed pupil, a cloudy cornea and the pressure settle it within a minute: measure the pressure first.',
    'Uveitis gives a small pupil and normal or low pressure; angle closure a mid-dilated pupil and very high pressure.',
  ],
  redFlags: [
    'Pressure above 40 mmHg with corneal oedema and a fixed, mid-dilated pupil.',
    'Self-resolving evening halos in a hyperope (intermittent angle closure): refer before the full attack.',
    'Bilateral closure with a myopic shift after starting topiramate — a different mechanism; pilocarpine and iridotomy do not help.',
  ],
  emergency: { timeLimitSec: 180 },
  sources: [
    'https://eyewiki.aao.org/Drug-induced_Acute_Angle_Closure_Glaucoma',
    'https://eyewiki.aao.org/Primary_vs._Secondary_Angle_Closure_Glaucoma',
  ],
};

export default angleClosurePowerCutCase;

import { buildFindings, type ClinicalCase } from '@core';

/** Macula-off temporal rhegmatogenous RD in a pseudophakic eye, central vision lost about 30 hours ago. */
const rdMaculaOffPseudophakic: ClinicalCase = {
  id: 'rd-macula-off-pseudophakic',
  difficulty: 4,
  tags: ['flashes-floaters', 'curtain', 'pseudophakia', 'sudden-vision-loss', 'macula-off', 'emergency'],
  patient: {
    name: 'Nikos Andreou',
    age: 67,
    sex: 'M',
    occupation: 'Retired ship\'s engineer who restores old motorbikes',
    personality: 'Stoic and practical; reports symptoms like an engine log (time, part, fault). Only here because his daughter drove him.',
    avatar: {
      skin: 2, hair: 'short', hairColor: '#9a958e', irisColor: '#3a2a1c',
      glasses: 'half-rim', facialHair: 'beard', headwear: 'none', accessory: 'none', outfit: '#2563eb',
    },
  },
  chiefComplaint:
    "Since I woke up yesterday I can't read with my right eye: the middle of everything is smeared, like oil on a lens. For a few days before that a grey shadow had been coming in from the nose side. I had the cataract done on that eye in the summer. I assumed it was the new lens settling.",
  triageNote: 'Brought by his daughter. Cataract surgery right eye 5 months ago. Central vision in the right eye went about 30 hours ago, on waking yesterday.',
  history: [
    { id: 'central', category: 'symptoms', q: 'When exactly did your central vision go?', a: 'Yesterday when I woke, about six. The night before I could still read the paper with that eye if I shut the left. In the morning, smeared in the middle.', relevance: 'key' },
    { id: 'curtain', category: 'symptoms', q: 'Before that, was there a shadow or curtain? From which side?', a: 'Five or six days ago a grey shadow came in from the nose side, like a door half closed. Every day it crept further towards the middle.', relevance: 'key' },
    { id: 'flashes', category: 'onset', q: 'Did flashes or floaters come first?', a: 'About ten days ago. Flicks of light at the outer edge in the dark, then a swarm of black specks, like soot from an exhaust.', relevance: 'key' },
    { id: 'surgery', category: 'ocular-history', q: 'Have you had any eye operations or laser?', a: 'Cataract out of the right eye in June, no complications. The left is on the waiting list.', relevance: 'key' },
    { id: 'myopia', category: 'ocular-history', q: 'Were you short-sighted before the operation?', a: 'A little, about minus two for driving since my forties. Now the right eye sees far without glasses, and the left still needs them.', relevance: 'helpful' },
    { id: 'pain', category: 'symptoms', q: 'Any pain, redness or sensitivity to light?', a: 'No pain at all. The eye looks white. That is partly why I waited.', relevance: 'helpful' },
    { id: 'delay', category: 'social', q: 'What made you wait before coming in?', a: 'I thought floaters were normal after the operation. I did not want to make a fuss. My daughter disagreed, loudly.', relevance: 'helpful' },
    { id: 'other-eye', category: 'symptoms', q: 'Any flashes or shadows in the left eye?', a: 'Nothing. It is a bit cloudy from its own cataract, otherwise normal.', relevance: 'neutral' },
    { id: 'lifting', category: 'social', q: 'Have you done anything strenuous lately?', a: 'I lifted a forty-kilo engine onto the bench the day before the flashes started. My daughter is sure that is what did it.', relevance: 'red-herring' },
  ],
  findings: buildFindings(67, {
    va: {
      OD: { uncorrected: 1.0, bestCorrected: 1.0, pinhole: 1.0, nearUncorrected: 1.2 },
      OS: { uncorrected: 0.8, bestCorrected: 0.1, pinhole: 0.3, nearUncorrected: 0.2 },
    },
    refraction: {
      OD: { sphere: -0.25, cylinder: -0.75, axis: 95, add: 2.5 },
      OS: { sphere: -2.0, cylinder: -0.5, axis: 90, add: 2.5 },
    },
    anterior: {
      OD: { lens: ['iol'], lensGrade: 0 },
      OS: { lens: ['nuclear-sclerosis'], lensGrade: 2 },
    },
    // Two quadrants and the macula off: a clear RAPD (it grows with the area of retina detached).
    pupils: { rapd: 'OD', rapdGrade: 2 },
    iop: { OD: 9, OS: 16 },
    // Temporal retina detached -> nasal field curtain; the macula is off, so the centre is lost too.
    fields: { OD: 'curtain-nasal' },
    amsler: { OD: { result: 'central-scotoma', center: { x: -3, y: 0 }, radius: 6 } },
    posterior: {
      OD: {
        vitreous: 'pigment-shafer',
        lesions: [{ type: 'retinal-tear', zone: 'superotemporal', density: 2 }],
        detachment: { zones: ['superotemporal', 'inferotemporal'], maculaOff: true },
      },
    },
  }),
  essentialTests: ['ophthalmoscopy', 'visual-acuity'],
  helpfulTests: ['pupils', 'pinhole', 'visual-fields', 'amsler', 'slit-lamp', 'tonometry'],
  diagnosis: 'retinal-detachment',
  differentials: ['retinal-tear', 'pvd', 'wet-amd', 'crvo'],
  urgency: 'emergency',
  management:
    'Macula-off rhegmatogenous retinal detachment, right eye, in a pseudophakic eye: a temporal detachment from a superotemporal horseshoe tear, with the macula off for about 30 hours. Phone the on-call vitreoretinal surgeon now, while he is still in the chair, and send him today: the macula has been off for less than three days, and prompt repair (usually vitrectomy after cataract surgery) gives the best chance of useful central vision. Until he is seen: no driving and minimal activity. Tell him plainly that some central vision may not come back. Before the left cataract operation, that eye needs a dilated peripheral examination, and the cataract surgeon must know about this detachment.',
  teachingPoints: [
    'Macula-off is not "too late": central vision lost within the last few days can still recover, and the result falls the longer the fovea stays detached. Ask when the centre went, to the hour; the referral is still immediate.',
    'Pseudophakia is a major risk factor for detachment, highest in the first year after surgery and in men and myopes. Every post-operative patient must know to report new flashes, floaters or a shadow the same day.',
    'A shadow from the nose side is a TEMPORAL detachment: the field is inverted side to side as well as up and down. Once it reached the macula, acuity fell to 20/200 and pinhole could not help.',
    'Shafer sign, a lower pressure in the detached eye (9 against 16 mmHg) and an RAPD that grows with the area of retina off all support the call.',
    'Wet AMD would show drusen with fluid or blood at the macula, and CRVO haemorrhages in every quadrant; here the retina is grey, elevated and folded behind a horseshoe tear.',
  ],
  redFlags: ['Central vision lost within the last 3 days (macula off)', 'Shafer sign', 'New flashes and floaters in a pseudophakic eye', 'Fellow eye awaiting cataract surgery'],
  emergency: { timeLimitSec: 150 },
  sources: [
    'https://eyewiki.aao.org/Retinal_Detachment',
    'https://wikem.org/wiki/Retinal_Detachment',
    'https://www.msdmanuals.com/professional/eye-disorders/retinal-disorders/retinal-detachment',
  ],
};

export default rdMaculaOffPseudophakic;

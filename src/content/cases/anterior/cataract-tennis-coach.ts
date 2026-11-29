import { buildFindings, type ClinicalCase } from '@core';

/** Steroid-induced posterior subcapsular cataract in a young transplant recipient: glare and near blur first. */
const cataractPscCase: ClinicalCase = {
  id: 'ant-cataract-tennis-coach',
  difficulty: 2,
  tags: ['gradual-vision-loss', 'glare', 'lens', 'steroids', 'young-adult'],
  patient: {
    name: 'Rhys Llewellyn',
    age: 36,
    sex: 'M',
    occupation: 'Tennis coach',
    personality: 'Endless patience with the under-twelves on Saturday mornings, none at all with his own eyes.',
    avatar: {
      skin: 1, hair: 'swept', hairColor: '#8a6a45', irisColor: '#4f6f8f',
      headwear: 'cap', outfit: '#f2f2f2',
    },
  },
  chiefComplaint:
    "When I serve into the sun the ball just disappears in a white glare, mostly with my left eye. And reading the score sheet or my phone is harder than seeing across the court, which seems backwards at my age.",
  history: [
    { id: 'glare', category: 'symptoms', q: 'When is it worst?', a: 'Bright sun and oncoming headlights. Indoors on a cloudy day I’m almost fine.', relevance: 'key' },
    { id: 'near', category: 'symptoms', q: 'Is near or far vision more affected?', a: 'Near. Holding the phone further away doesn’t help either.', relevance: 'key' },
    { id: 'steroids', category: 'medications', q: 'Do you take any steroids — tablets, inhalers, creams or drops?', a: 'Prednisolone 7.5 mg every day since my kidney transplant seven years ago, plus tacrolimus and mycophenolate.', relevance: 'key' },
    { id: 'onset', category: 'onset', q: 'Did it come on suddenly or gradually?', a: 'Gradually, over about a year. The left is clearly worse than the right.', relevance: 'key' },
    { id: 'diabetes', category: 'medical', q: 'Has anyone mentioned diabetes or high sugar?', a: 'They check it at every transplant clinic. Borderline once, normal since.', relevance: 'helpful' },
    { id: 'distortion', category: 'symptoms', q: 'Do straight lines look bent, or is there a dark patch in the middle?', a: 'No bends, no dark patch. Just washed out, like frosted glass.', relevance: 'helpful' },
    { id: 'pain', category: 'symptoms', q: 'Any pain, redness, or pain when you move the eye?', a: 'None. It doesn’t hurt at all.', relevance: 'helpful' },
    { id: 'sunglasses', category: 'social', q: 'Do you wear sunglasses on court?', a: 'Never. I like to see the ball properly. Well, I used to.', relevance: 'neutral' },
    { id: 'fhx', category: 'family', q: 'Any eye disease in the family?', a: 'My gran had macular degeneration in her eighties.', relevance: 'red-herring' },
  ],
  findings: buildFindings(36, {
    va: {
      OD: { uncorrected: 0.1, bestCorrected: 0.1, pinhole: 0.1, nearUncorrected: 0.2 },
      OS: { uncorrected: 0.3, bestCorrected: 0.3, pinhole: 0.3, nearUncorrected: 0.5 },
    },
    refraction: {
      OD: { sphere: 0, cylinder: 0, axis: 180 },
      OS: { sphere: -0.25, cylinder: 0, axis: 180 },
    },
    retinoscopyReflex: { OS: 'dull' },
    redReflex: { OS: 'dull' },
    anterior: {
      // A plaque on the back capsule, right on the visual axis: early in OD, denser in OS.
      OD: { lens: ['posterior-subcapsular'], lensGrade: 1 },
      OS: { lens: ['posterior-subcapsular'], lensGrade: 2 },
    },
    iop: { OD: 17, OS: 18 },
  }),
  essentialTests: ['slit-lamp', 'visual-acuity'],
  helpfulTests: ['pinhole', 'pupils', 'ophthalmoscopy', 'amsler', 'tonometry', 'phoropter', 'retinoscopy', 'color-vision'],
  diagnosis: 'cataract',
  differentials: ['central-serous', 'dry-amd', 'diabetic-macular-edema', 'optic-neuritis'],
  urgency: 'routine',
  management:
    'Refer routinely to ophthalmology for cataract surgery, left eye first: the glare already limits his work, posterior subcapsular cataracts progress quickly, and the outcome in a young eye is excellent. Write to his transplant team: he must not change his prednisolone himself, and whether a lower dose is possible is their decision. Check the pressure at every visit, since steroids raise it in responders, and ask the transplant clinic to keep checking his blood sugar. Until surgery: a peaked cap and polarised sunglasses on court. A new prescription will not help.',
  teachingPoints: [
    'A posterior subcapsular cataract is a plaque on the back of the lens, right on the visual axis. It gives glare in bright light and near blur out of proportion to distance acuity, because the pupil constricts in sunlight and for near.',
    'A cataract before 50: ask about steroids by any route (tablets, inhalers, creams, drops), diabetes, injury, uveitis and radiotherapy. Long-term transplant immunosuppression is a classic cause.',
    'Distance acuity in a dim test room can under-sell a posterior subcapsular cataract: ask about glare, look for the central dark shadow in the red reflex, and do not expect the pinhole to help.',
    'Long-term steroids raise the pressure in responders as well as clouding the lens: measure it in every patient who takes them.',
    'A normal macula and Amsler grid, brisk pupils with no RAPD and normal colour vision rule out the other causes of blur in a young adult: central serous chorioretinopathy (also linked to steroids) and optic neuritis.',
  ],
  redFlags: [
    'An RAPD or reduced colour vision: look at the optic nerve, not the lens.',
    'Distortion or a central grey patch in a steroid user (central serous chorioretinopathy).',
    'Raised pressure on long-term steroids (steroid response).',
  ],
  sources: [
    'https://eyewiki.aao.org/Ocular_Manifestations_of_Corticosteroids',
    'https://eyewiki.aao.org/Steroid-Induced_Glaucoma',
    'https://eyewiki.aao.org/Cataract',
  ],
};

export default cataractPscCase;

import { buildFindings, type ClinicalCase } from '@core';

/** Intermittent exotropia of the divergence-excess type: manifest at distance, controlled at near. */
const intermittentExotropiaBeach: ClinicalCase = {
  id: 'intermittent-exotropia-beach-photos',
  difficulty: 3,
  tags: ['paediatric', 'strabismus', 'eye-turn', 'binocular-vision'],
  patient: {
    name: 'Tala Reyes',
    age: 8,
    sex: 'F',
    occupation: 'Year 4 pupil and junior swim-squad sprinter',
    personality: 'Sunny and competitive; times everything, including how long the eye test takes.',
    avatar: {
      skin: 2,
      hair: 'ponytail',
      hairColor: '#1a120d',
      irisColor: '#3a2415',
      glasses: 'none',
      facialHair: 'none',
      headwear: 'none',
      accessory: 'none',
      outfit: '#f97316',
    },
  },
  chiefComplaint:
    "Dad: \"In half of our holiday photos her right eye is pointing off to the side. It happens when she's tired or staring into the distance, then it snaps back. And on the beach she screws one eye shut the whole time.\" Tala: \"It doesn't feel weird. Can I go now? I've got training.\"",
  triageNote: 'Accompanied by father. Parent reports right eye drifts outward intermittently, mainly looking far away. Brought photos on his phone.',
  history: [
    { id: 'when', category: 'symptoms', q: 'When do you see the eye drift: looking far away, reading, or when she is tired?', a: 'Dad: "Far away. Looking out of the car window, watching the coach across the pool, at the end of a long day. When she reads or draws, I have never seen it."', relevance: 'key' },
    { id: 'sun', category: 'symptoms', q: 'Does she close or cover one eye in bright sunlight?', a: 'Dad: "Always. At the beach she walks around with one eye shut like a pirate. Her sister never does that."', relevance: 'key' },
    { id: 'reading', category: 'symptoms', q: 'Tala, when you read, do words move, double up, or give you a headache?', a: 'Tala: "No. I read under the covers with a torch. Don\'t tell Dad." Dad: "I know."', relevance: 'key' },
    { id: 'onset', category: 'onset', q: 'How long has this been happening, and is it getting more frequent?', a: 'Dad: "We first saw it in photos when she was about four. Lately maybe a bit more often, or we just notice more."', relevance: 'helpful' },
    { id: 'double', category: 'symptoms', q: 'Tala, do you ever see two of things?', a: 'Tala: "Not really. Sometimes when I\'m really tired my eye feels funny and I blink and it\'s fine."', relevance: 'helpful' },
    { id: 'neuro', category: 'medical', q: 'Any headaches, vomiting, clumsiness, a head injury, or a droopy eyelid?', a: 'Dad: "None of those. She is healthy and fast. Annoyingly fast."', relevance: 'key' },
    { id: 'family', category: 'family', q: 'Has anyone in the family had a squint, eye surgery or strong glasses?', a: 'Dad: "My sister had an operation for an eye that turned out, when she was small. Nobody wears thick glasses."', relevance: 'helpful' },
    { id: 'birth', category: 'medical', q: 'Was she born on time, and has development been normal?', a: 'Dad: "Born at 40 weeks, no problems. Walked at ten months and has not stopped."', relevance: 'neutral' },
    { id: 'goggles', category: 'social', q: 'Could the tight swimming goggles be pulling the eye out?', a: 'Dad: "That was my mother\'s theory. But we have photos from before she ever swam."', relevance: 'red-herring' },
  ],
  findings: buildFindings(8, {
    va: {
      OD: { uncorrected: 0, bestCorrected: 0, pinhole: 0, nearUncorrected: 0 },
      OS: { uncorrected: 0, bestCorrected: 0, pinhole: 0, nearUncorrected: 0 },
    },
    refraction: {
      OD: { sphere: 0.5, cylinder: 0, axis: 180 },
      OS: { sphere: 0.5, cylinder: -0.25, axis: 180 },
    },
    motility: {
      distance: { horizontal: -25, vertical: 0, type: 'intermittent-tropia', deviatingEye: 'OD' },
      near: { horizontal: -8, vertical: 0, type: 'phoria' },
      versions: {},
      npcCm: 5,
      diplopia: 'none',
      headPosture: 'none',
    },
  }),
  essentialTests: ['cover-test', 'motility'],
  helpfulTests: ['visual-acuity', 'convergence', 'retinoscopy', 'ophthalmoscopy', 'pupils'],
  diagnosis: 'intermittent-exotropia',
  differentials: ['convergence-insufficiency', 'cn3-palsy', 'amblyopia', 'accommodative-esotropia'],
  urgency: 'routine',
  management:
    'Not urgent, and the photos are useful evidence. Refer routinely to a paediatric ophthalmologist or orthoptist for a control score (e.g. Newcastle), stereoacuity, a prolonged occlusion (patch) test and measurement at true far distance, with a cycloplegic refraction; her low hyperopia does not need glasses. Many children stay stable with observation every 6 months. Part-time patching or overminus lenses can improve control if it slips; surgery is for poor or worsening control. Tell her father to come back sooner if the turn becomes constant or she reports double vision.',
  teachingPoints: [
    'The cover test at two distances carries the diagnosis: 25Δ intermittent right exotropia at distance but only an 8Δ exophoria at near. Distance exceeding near by 10Δ or more is the divergence-excess pattern.',
    'Convergence insufficiency is the mirror image: larger at NEAR, stays a phoria, a receded near point of convergence and symptoms when reading. Tala has a 5 cm NPC and reads comfortably.',
    'Full, comitant versions with no ptosis and normal pupils rule out a third-nerve palsy; equal 20/20 acuity means no amblyopia, because she is binocular whenever the eyes are aligned.',
    'Shutting one eye in bright sunlight is the classic history. Measure outdoors or down a long corridor, and do a 30–60 minute patch test: if the near angle grows, the "divergence excess" was simulated (basic type).',
    'In the PEDIG observation study few children with untreated intermittent exotropia deteriorated over three years, so watchful waiting is a legitimate first plan.',
  ],
  redFlags: [
    'A new constant deviation, diplopia, a droopy lid, unequal pupils or a deviation that changes with gaze direction suggests an acquired nerve palsy, not intermittent exotropia.',
    'Headaches, vomiting or clumsiness with a new eye turn in a child need same-day neurological assessment.',
  ],
  sources: [
    'https://eyewiki.aao.org/Intermittent_Exotropia',
    'https://pubmed.ncbi.nlm.nih.gov/30690128/',
  ],
};

export default intermittentExotropiaBeach;

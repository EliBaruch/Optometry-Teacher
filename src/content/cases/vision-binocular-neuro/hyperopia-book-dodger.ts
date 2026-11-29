import { buildFindings, type ClinicalCase } from '@core';

/** Manifest hyperopia in a 10-year-old: reading avoidance and homework headaches, not an attention problem. */
const hyperopiaBookDodger: ClinicalCase = {
  id: 'hyperopia-book-dodger',
  difficulty: 2,
  tags: ['refractive', 'paediatric', 'reading', 'headache', 'eyestrain'],
  patient: {
    name: 'Jonah Whitaker',
    age: 10,
    sex: 'M',
    occupation: 'Year 5 pupil and skate-park regular',
    personality: 'Can land an ollie, answers in shrugs until you mention skateboards, then will not stop talking.',
    avatar: {
      skin: 0,
      hair: 'short',
      hairColor: '#b5562b',
      irisColor: '#5b7a99',
      glasses: 'none',
      facialHair: 'none',
      headwear: 'none',
      accessory: 'none',
      outfit: '#f97316',
    },
  },
  chiefComplaint:
    "When I read, my eyes go fuzzy and my head hurts here (points to his forehead). After one page the words start swimming. I'd rather be at the skate park. Mum thinks I'm just making excuses.",
  triageNote: 'Accompanied by mum. Teacher has raised concerns about reading and attention. Passed a basic distance screening in Year 1. No previous glasses.',
  history: [
    { id: 'reading', category: 'symptoms', q: 'What happens when you read?', a: 'After about a page the words go blurry and a bit wobbly, and my eyes get hot. I rub them and it gets better for a bit, then it goes fuzzy again.', relevance: 'key' },
    { id: 'avoidance', category: 'social', q: 'Does he avoid reading or homework?', a: 'Mum: "Every evening is a battle. He does maths in his head, but he hides from reading. His teacher wondered about attention, yet he\'ll watch skate videos on the living-room TV for an hour."', relevance: 'key' },
    { id: 'headache', category: 'symptoms', q: 'When do the headaches come, and are they ever there when you wake up?', a: 'After school or homework, here on my forehead. Never when I wake up, and never in the summer holidays. Mum: "No sickness, and he doesn\'t wake at night."', relevance: 'key' },
    { id: 'distance', category: 'symptoms', q: 'Can you see the board at school?', a: 'Mostly. Sometimes the board goes a bit fuzzy too, mostly in the last lessons of the day.', relevance: 'helpful' },
    { id: 'double', category: 'symptoms', q: 'Do you ever see two of things, or does one eye wander?', a: 'No double. Mum: "I\'ve never seen an eye turn, and believe me, I watch."', relevance: 'helpful' },
    { id: 'family', category: 'family', q: 'Does anyone in the family wear glasses, or have a turned or lazy eye?', a: 'Mum: "My sister wore a patch for a lazy eye as a child. I\'ve been long-sighted since my thirties and wear glasses for everything now."', relevance: 'helpful' },
    { id: 'health', category: 'medical', q: 'Any health problems, and was he born on time?', a: 'Mum: "Full term, healthy. He had grommets at four, and his hearing is fine now."', relevance: 'neutral' },
    { id: 'gaming', category: 'social', q: 'Could too much gaming be ruining his eyes?', a: 'Mum: "His grandad is sure of it. But he only games at weekends, and the reading trouble is every day."', relevance: 'red-herring' },
  ],
  findings: buildFindings(10, {
    va: {
      OD: { uncorrected: 0.2, bestCorrected: 0.0, pinhole: 0.0, nearUncorrected: 0.4 },
      OS: { uncorrected: 0.2, bestCorrected: 0.0, pinhole: 0.0, nearUncorrected: 0.4 },
    },
    refraction: {
      OD: { sphere: 4.0, cylinder: 0, axis: 180 },
      OS: { sphere: 4.25, cylinder: -0.25, axis: 90 },
    },
    motility: {
      distance: { horizontal: 0, vertical: 0, type: 'ortho' },
      near: { horizontal: 6, vertical: 0, type: 'phoria' },
      npcCm: 5,
    },
    // Unaided push-up amplitude: about 4 D of his focusing is already spent clearing the hyperopia.
    accommodation: { amplitudeD: { OD: 10, OS: 10 }, facilityCpm: 4 },
  }),
  essentialTests: ['visual-acuity', 'retinoscopy'],
  helpfulTests: ['pinhole', 'phoropter', 'cover-test', 'motility', 'convergence', 'ophthalmoscopy'],
  diagnosis: 'hyperopia',
  differentials: ['convergence-insufficiency', 'accommodative-esotropia', 'amblyopia', 'myopia'],
  urgency: 'routine',
  management:
    'Confirm with cycloplegic retinoscopy (cyclopentolate 1%), then prescribe full-time glasses close to the full result (about +3.50 DS OD and +3.75 DS OS: the full plus less about 0.50 D so distance stays clear). Explain to mum and the school that this is a focusing problem, not an attention problem. Review in 6–8 weeks with a cover test in and out of the glasses and a fresh look at accommodation; if symptoms persist in glasses, reassess accommodation and vergence before considering vision therapy.',
  teachingPoints: [
    'This hyperopia is manifest, not latent: at 10 he can still clear +4 D for distance, but holding that effort all day, plus another 2.50 D to read, is more than he can sustain, so distance softens as he tires (about 20/32 here), near is worse, and retinoscopy shows "with" motion that needs about +4 D to neutralise.',
    'Reading avoidance, homework headaches and "poor attention" in a child call for a refractive and binocular work-up first, before anyone mentions learning or attention problems.',
    'Unaided push-up amplitude is low for his age (10 D, below the 12.5 D minimum; about 15 D is average at 10) because about 4 D of it is already spent clearing the image. Correct the hyperopia and the reserve returns.',
    'A near esophoria with straight eyes on the cover test is the accommodative effort showing. A tropia would make it accommodative esotropia; an exophoria at near with a receded NPC would point to convergence insufficiency.',
    'At about +4 D in each eye, check best-corrected acuity: 20/20 in each eye here means no bilateral refractive amblyopia, which becomes a real risk from about +5 D of equal hyperopia.',
  ],
  redFlags: [
    'Headaches on waking, vomiting or new double vision need a dilated disc check for raised intracranial pressure.',
    'Any eye turn on the cover test makes this a strabismus case: full cycloplegic plus and close follow-up for amblyopia.',
  ],
  sources: [
    'https://eyewiki.aao.org/Hyperopia',
    'https://eyewiki.aao.org/Amblyopia',
  ],
};

export default hyperopiaBookDodger;

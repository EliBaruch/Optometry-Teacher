import { buildFindings, type ClinicalCase } from '@core';

/** Adult-onset low myopia found by night: floodlit matches and the drive home. */
const myopiaFloodlitReferee: ClinicalCase = {
  id: 'myopia-floodlit-referee',
  difficulty: 1,
  tags: ['refractive', 'adult', 'gradual-blur', 'night-driving', 'driving-standard'],
  patient: {
    name: 'Lucía Fernández',
    age: 24,
    sex: 'F',
    occupation: 'Bank call-centre adviser and women\'s-league football referee',
    personality: 'Firm, fair and a little theatrical with her hands; reports her symptoms like a match report.',
    avatar: {
      skin: 2,
      hair: 'ponytail',
      hairColor: '#2a1a12',
      irisColor: '#4a2e1a',
      glasses: 'none',
      facialHair: 'none',
      headwear: 'none',
      accessory: 'none',
      outfit: '#facc15',
    },
  },
  chiefComplaint:
    "Under the floodlights on Wednesday I couldn't read the shirt numbers from the halfway line. I had to jog right up to book the right player. Driving home, the road signs only come clear at the last second. In daylight it's just a bit soft. I'm 24, surely I'm too young for glasses?",
  triageNote: 'First eye test since school. Drives to evening matches. No glasses or contact lenses.',
  history: [
    { id: 'onset', category: 'onset', q: 'When did you first notice the distance blur?', a: 'This season, so since about August. Last season I could read the clock on the scoreboard from the centre circle. It crept up, it didn\'t happen overnight.', relevance: 'key' },
    { id: 'night', category: 'symptoms', q: 'Is it worse at night or in dim light?', a: 'Much worse. Floodlit matches and the drive home in the dark are the worst, and headlights look a bit starry. On a sunny Saturday morning it\'s only slightly soft.', relevance: 'key' },
    { id: 'near', category: 'symptoms', q: 'How is your near vision, on your phone or the screens at work?', a: 'Perfect. I read the small print on the match cards and my screens all day, no trouble at all.', relevance: 'key' },
    { id: 'previous', category: 'ocular-history', q: 'Have you ever worn glasses or failed an eye test?', a: 'Passed everything at school. At my driving test at 17 I read the number plate easily.', relevance: 'helpful' },
    { id: 'family', category: 'family', q: 'Does anyone in your family wear glasses for distance?', a: 'Mum, since university, and my brother wears contacts. Dad only needs readers.', relevance: 'helpful' },
    { id: 'near-work', category: 'social', q: 'How many hours a day do you spend on screens or close work?', a: 'Eight hours of calls on two monitors, then my phone on the train, then the Laws of the Game in the evening for my next refereeing grade.', relevance: 'helpful' },
    { id: 'health', category: 'medical', q: 'Any medical conditions, such as diabetes, or new medicines?', a: 'None. No medication at all. I had bloods taken for the referees\' fitness check in July and everything was normal.', relevance: 'helpful' },
    { id: 'symptoms', category: 'symptoms', q: 'Any pain, redness, double vision, flashes or floaters?', a: 'None of that. My eyes feel fine. It\'s only the blur.', relevance: 'neutral' },
    { id: 'blue-light', category: 'social', q: 'Could the floodlights or the screens at work have damaged your eyes?', a: 'A colleague swears the blue light from our monitors "burns" your eyes. I bought blue-light glasses online and the shirt numbers are still blurry.', relevance: 'red-herring' },
  ],
  findings: buildFindings(24, {
    va: {
      OD: { uncorrected: 0.5, bestCorrected: -0.1, pinhole: 0.1, nearUncorrected: 0 },
      OS: { uncorrected: 0.6, bestCorrected: -0.1, pinhole: 0.1, nearUncorrected: 0 },
    },
    refraction: {
      OD: { sphere: -1.25, cylinder: 0, axis: 180 },
      OS: { sphere: -1.5, cylinder: -0.25, axis: 180 },
    },
    keratometry: {
      OD: { k1: 43.0, k2: 43.25, axisK1: 180, mires: 'regular' },
      OS: { k1: 43.0, k2: 43.5, axisK1: 180, mires: 'regular' },
    },
    external: { squinting: true },
  }),
  essentialTests: ['visual-acuity', 'retinoscopy'],
  helpfulTests: ['pinhole', 'phoropter', 'keratometry', 'slit-lamp', 'fluorescein', 'cover-test', 'ophthalmoscopy'],
  diagnosis: 'myopia',
  differentials: ['keratoconus', 'astigmatism', 'dry-eye', 'anisometropia'],
  urgency: 'routine',
  management:
    'Prescribe her first distance spectacles (OD −1.25 DS, OS −1.50 −0.25 × 180), with the least minus that gives the best acuity and an anti-reflection coating for night driving, and tell her she must wear them for every drive. Once she has adapted, daily soft contact lenses suit refereeing well. Myopia control is for children, so there is no case for atropine at 24. Recheck in 12–24 months, sooner if the blur keeps creeping.',
  teachingPoints: [
    'Adult-onset myopia is common: a first low prescription in the early twenties, after years of heavy near work, is an ordinary story. Pinhole lifts her from about 20/63 to 20/25, so the blur is optical.',
    'Night makes low myopia worse: the pupil dilates, so the blur circle and spherical aberration grow, and the eye drifts towards its resting dark focus ("night myopia"). A prescription that is "only a bit soft" by day becomes unsafe under floodlights and headlights.',
    'Uncorrected she is below the 6/12 (20/40) driving standard with both eyes open: advise her to wear the correction for every drive, and record that you told her.',
    'Regular, low corneal cylinder with clean mires rules out keratoconus, the condition to remember in a young adult whose vision is drifting; a normal tear break-up time rules out dry eye as the cause of blur that varies.',
    'In an adult, ask about diabetes and new medication before putting a myopic shift down to near work. A sudden change needs a cause; a slow creep over a season in a healthy person does not.',
  ],
  redFlags: [
    'Uncorrected acuity below the driving standard: advise her not to drive without her correction.',
    'A rapid myopic shift with thirst, weight loss or a new medicine (e.g. topiramate) needs a medical cause excluded, not just new lenses.',
  ],
  sources: [
    'https://eyewiki.aao.org/Myopia',
    'https://www.gov.uk/driving-eyesight-rules',
  ],
};

export default myopiaFloodlitReferee;

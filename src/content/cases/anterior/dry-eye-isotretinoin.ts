import { buildFindings, type ClinicalCase } from '@core';

/** Drug-induced evaporative dry eye: isotretinoin shuts down the meibomian glands of a young contact-lens wearer. */
const dryEyeIsotretinoinCase: ClinicalCase = {
  id: 'ant-dry-eye-isotretinoin',
  difficulty: 1,
  tags: ['dry-eye', 'ocular-surface', 'contact-lens', 'medication', 'young-adult'],
  patient: {
    name: 'Tariq Hassan',
    age: 22,
    sex: 'M',
    occupation: 'Second-year nursing student',
    personality: 'Reads the leaflet of every medicine he takes, and has highlighted most of this one.',
    avatar: {
      skin: 2, hair: 'short', hairColor: '#1f1712', irisColor: '#4a2f1c',
      glasses: 'square', facialHair: 'stubble', outfit: '#3d6e8f',
    },
  },
  chiefComplaint:
    "Both eyes burn and feel gritty, and by lunchtime my contact lenses feel like cling film. I've had to come in my old glasses. It started a few weeks after the dermatologist put me on the acne tablets.",
  history: [
    { id: 'drug', category: 'medications', q: 'Which acne tablets, and since when?', a: 'Isotretinoin, 40 mg a day. Ten weeks now. My skin is finally clearing, so I really don’t want to stop.', relevance: 'key' },
    { id: 'lips', category: 'symptoms', q: 'Any other dryness — lips, skin, nose?', a: 'My lips are cracked all the time, I carry lip balm everywhere, and I get the odd nosebleed. The leaflet warned me.', relevance: 'key' },
    { id: 'itch', category: 'symptoms', q: 'Is it itchy, or more burning and gritty?', a: 'Burning, gritty, like sand. Not itchy at all.', relevance: 'key' },
    { id: 'cl', category: 'ocular-history', q: 'What contact lenses do you wear, and for how long a day?', a: 'Monthly soft lenses, twelve hours on placement days. I never sleep in them and I use the proper solution.', relevance: 'helpful' },
    { id: 'discharge', category: 'symptoms', q: 'Any sticky discharge, or eyes glued shut in the morning?', a: 'No, nothing sticky. Just a bit of white froth in the corners sometimes.', relevance: 'helpful' },
    { id: 'pain', category: 'symptoms', q: 'Is one eye red and very painful, or sensitive to light?', a: 'No, both are the same, just uncomfortable. Light is fine.', relevance: 'helpful' },
    { id: 'headache', category: 'medical', q: 'Any headaches or moments where your vision greys out?', a: 'No headaches. I asked because the leaflet mentions that too.', relevance: 'helpful' },
    { id: 'night', category: 'symptoms', q: 'Is your vision worse at night?', a: 'Not really, the streetlights are fine.', relevance: 'neutral' },
    { id: 'gym', category: 'social', q: 'Do you swim or go to the gym?', a: 'Gym three times a week. No swimming.', relevance: 'red-herring' },
  ],
  findings: buildFindings(22, {
    va: {
      OD: { uncorrected: 1.0, bestCorrected: 0.0, pinhole: 0.2 },
      OS: { uncorrected: 1.0, bestCorrected: 0.0, pinhole: 0.2 },
    },
    refraction: {
      OD: { sphere: -2.5, cylinder: 0, axis: 180 },
      OS: { sphere: -2.5, cylinder: 0, axis: 180 },
    },
    anterior: {
      // Isotretinoin atrophies the meibomian glands: capped orifices, a thin oily layer, fast break-up
      // and an inferior band of punctate staining in both eyes. Conjunctiva quiet: no papillae or follicles.
      OD: { lids: ['meibomian-dysfunction'], cornea: ['punctate-keratitis', 'reduced-tbut'], fluorescein: 'inferior-punctate', tbutSec: 4 },
      OS: { lids: ['meibomian-dysfunction'], cornea: ['punctate-keratitis', 'reduced-tbut'], fluorescein: 'inferior-punctate', tbutSec: 4 },
    },
  }),
  essentialTests: ['slit-lamp', 'fluorescein'],
  helpfulTests: ['visual-acuity', 'pinhole', 'phoropter', 'ophthalmoscopy'],
  diagnosis: 'dry-eye',
  differentials: ['allergic-conjunctivitis', 'microbial-keratitis', 'viral-conjunctivitis', 'hsv-keratitis'],
  urgency: 'routine',
  management:
    'Explain that isotretinoin shrinks the oil glands of the lids, so the tear film evaporates: it is a known, reversible side effect and no reason to stop a course that is working. Preservative-free lubricants 4–6 times a day (a lipid-containing drop helps), warm compresses with lid massage morning and night, and a lubricating gel at bedtime. Cut lens wear to a few hours a day or switch to daily disposables until the course ends, and wear glasses for long shifts. Write to his dermatologist with the findings. Review in 6 weeks and again after the course; the glands usually recover over months.',
  teachingPoints: [
    'Isotretinoin is a classic drug cause of evaporative dry eye: it atrophies the meibomian glands, so break-up time falls and the lower cornea stains. Cracked lips are the clue sitting in front of you.',
    'Always ask about medicines in a dry eye: isotretinoin, antihistamines, antidepressants and beta-blockers all reduce or destabilise the tears.',
    'Contact-lens intolerance is often the first symptom of a failing tear film, not a lens fault.',
    'Both eyes, burning without itch, no discharge and a clear stroma: this is not allergy and not infection. A painful, light-sensitive eye with a white spot in a lens wearer would be microbial keratitis.',
    'Headache or transient visual obscurations on isotretinoin, especially with a tetracycline, means look at the discs: it can raise intracranial pressure.',
  ],
  redFlags: [
    'One painful, red, light-sensitive eye with a corneal infiltrate in a lens wearer (microbial keratitis).',
    'Headache or greying-out of vision on isotretinoin: examine the optic discs for swelling.',
  ],
  sources: [
    'https://eyewiki.aao.org/Ocular_Manifestations_of_Isotretinoin',
    'https://eyewiki.aao.org/Meibomian_Gland_Dysfunction_(MGD)',
    'https://eyewiki.aao.org/Contact_Lens_Complications',
  ],
};

export default dryEyeIsotretinoinCase;

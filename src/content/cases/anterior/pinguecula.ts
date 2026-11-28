import { buildFindings, type ClinicalCase } from '@core';

/** Bilateral, stable nasal pingueculae in an outdoor worker — stays off the cornea, so reassure. */
const pingueculaCase: ClinicalCase = {
  id: 'ant-pinguecula-avocado-farmer',
  difficulty: 1,
  tags: ['ocular-surface', 'uv-exposure', 'outdoor-worker', 'reassurance'],
  patient: {
    name: 'Sipho Ndlovu',
    age: 56,
    sex: 'M',
    occupation: 'Avocado farmer',
    personality: 'Knows every tree on the farm by name; came in because his daughter searched "yellow spot on eye".',
    avatar: {
      skin: 5, hair: 'short', hairColor: '#4a4644', irisColor: '#2a160c',
      facialHair: 'moustache', headwear: 'cap', outfit: '#5b7f3a',
    },
  },
  chiefComplaint:
    "There's a yellowish bump on the white of both my eyes, on the side by my nose. My daughter looked it up and now she's sure it's the thing my cousin had cut off his eye. On windy days they feel a bit gritty.",
  history: [
    { id: 'uv', category: 'social', q: 'How much time do you spend outdoors?', a: 'All day, every day — thirty years in the orchard. Sunglasses? Only when I drive.', relevance: 'key' },
    { id: 'duration', category: 'onset', q: 'How long have they been there, and are they growing?', a: 'My wife noticed them years ago. I compared old photos and they look the same to me.', relevance: 'key' },
    { id: 'irritation', category: 'symptoms', q: 'Do they get red, sore or gritty?', a: 'A bit gritty after a dusty, windy day. Never painful, never properly red.', relevance: 'key' },
    { id: 'vision', category: 'symptoms', q: 'Has your vision changed?', a: 'Far is fine. I need readers for the nursery catalogue, that’s all.', relevance: 'helpful' },
    { id: 'pain-discharge', category: 'symptoms', q: 'Any pain, discharge or itch?', a: 'None of those.', relevance: 'helpful' },
    { id: 'cousin', category: 'family', q: 'What did your cousin have?', a: 'Something growing onto the coloured part of his eye. They cut it off and stitched a patch of tissue over it.', relevance: 'helpful' },
    { id: 'injury', category: 'ocular-history', q: 'Any injury, chemical splash or eye surgery?', a: 'Spray blew back in my face once. I washed it out straight away and nothing came of it.', relevance: 'neutral' },
    { id: 'meds', category: 'medications', q: 'Do you take any medicines?', a: 'One for blood pressure, and my wife makes me take garlic capsules.', relevance: 'red-herring' },
  ],
  findings: buildFindings(56, {
    // Yellow-white raised nodules at the nasal limbus of both eyes, not crossing onto the cornea; quiet, no staining.
    anterior: {
      OD: { conjunctiva: ['pinguecula'] },
      OS: { conjunctiva: ['pinguecula'] },
    },
  }),
  essentialTests: ['slit-lamp'],
  helpfulTests: ['visual-acuity', 'keratometry', 'fluorescein'],
  diagnosis: 'pinguecula',
  differentials: ['pterygium', 'episcleritis', 'dry-eye', 'allergic-conjunctivitis'],
  urgency: 'routine',
  management:
    'Reassure him and his daughter: these are pingueculae, sun-and-wind wear of the conjunctiva that stays off the cornea, unlike the pterygium his cousin had removed. Wraparound UV-blocking sunglasses and a wide-brimmed hat outdoors, lubricating drops on windy, dusty days, and a short course of a topical anti-inflammatory only if one flares (pingueculitis). Photograph them as a baseline and recheck at his yearly eye examination; come back sooner if one starts to grow onto the cornea, changes texture or bleeds.',
  teachingPoints: [
    'A pinguecula is a yellow-white, slightly raised nodule at the 3 or 9 o’clock limbus, usually nasal, that stays on the conjunctiva. Once tissue crosses the limbus onto the cornea it is a pterygium.',
    'Both are markers of lifetime UV, wind and dust. Bilateral, symmetric, stable lesions in an outdoor worker are the classic picture.',
    'Keratometry is regular: a pinguecula does not flatten the cornea or induce astigmatism, unlike an advancing pterygium.',
    'An inflamed pinguecula (pingueculitis) gives a localised red patch around the yellow nodule; episcleritis gives a salmon-pink sector with no nodule.',
    'Gelatinous or leukoplakic lesions, feeder vessels or an atypical position suggest ocular surface squamous neoplasia: photograph and refer.',
  ],
  redFlags: [
    'Growth across the limbus, a gelatinous or leukoplakic texture, feeder vessels or bleeding (possible surface neoplasia).',
  ],
  sources: [
    'https://eyewiki.aao.org/Pinguecula',
    'https://www.merckmanuals.com/professional/eye-disorders/conjunctival-and-scleral-disorders/pinguecula-and-pterygium',
  ],
};

export default pingueculaCase;

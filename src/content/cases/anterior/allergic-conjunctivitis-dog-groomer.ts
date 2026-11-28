import { buildFindings, type ClinicalCase } from '@core';

/** Perennial allergic conjunctivitis from animal dander at work, kept red by over-the-counter decongestant drops. */
const allergicConjGroomerCase: ClinicalCase = {
  id: 'ant-allergic-conj-dog-groomer',
  difficulty: 1,
  tags: ['red-eye', 'conjunctivitis', 'itch', 'perennial', 'occupational', 'adult'],
  patient: {
    name: 'Bridget Nolan',
    age: 44,
    sex: 'F',
    occupation: 'Dog groomer with her own mobile van',
    personality: 'Knows every dog on her round by name, and about half of their owners.',
    avatar: {
      skin: 0, hair: 'ponytail', hairColor: '#a4512a', irisColor: '#5b7a4c',
      accessory: 'earrings', outfit: '#6c4a8e',
    },
  },
  chiefComplaint:
    "My eyes itch all day, every day, all year. I've been using those get-the-red-out drops from the chemist for months and now they're redder than ever. I'd honestly like to put my eyeballs in the freezer.",
  history: [
    { id: 'itch', category: 'symptoms', q: 'Is it mostly itch, or burning and grit?', a: 'Itch. The inner corners especially. I rub them with the back of my wrist between dogs.', relevance: 'key' },
    { id: 'pattern', category: 'onset', q: 'Is it there all year, or only in some seasons?', a: 'All year, but it’s worst on long grooming days. Two weeks in Crete last summer and they were perfect by day three.', relevance: 'key' },
    { id: 'atopy', category: 'medical', q: 'Hay fever, asthma or eczema?', a: 'Hay fever as a teenager. These days my nose runs at work, and I sneeze my head off when I brush out a husky.', relevance: 'key' },
    { id: 'drops', category: 'medications', q: 'Which drops are you using, and how often?', a: 'Redness-relief drops from the chemist, four or five times a day. They work for an hour and then it comes back worse.', relevance: 'key' },
    { id: 'discharge', category: 'symptoms', q: 'Any discharge?', a: 'Stringy white stuff I can pull out of the corner like a thread. Never yellow, never stuck shut.', relevance: 'helpful' },
    { id: 'both', category: 'onset', q: 'Both eyes equally?', a: 'Both, equally. If one is bad, so is the other.', relevance: 'helpful' },
    { id: 'cold', category: 'medical', q: 'Any recent cold, sore throat, or anyone at home with red eyes?', a: 'No cold, and my husband’s eyes are fine. He keeps telling me to stop rubbing.', relevance: 'helpful' },
    { id: 'vision', category: 'symptoms', q: 'Is your vision affected?', a: 'Only when the stringy stuff floats across. Blink it away and it’s fine.', relevance: 'neutral' },
    { id: 'fhx', category: 'family', q: 'Any eye problems in the family?', a: 'My dad had a cataract done at seventy. That’s about it.', relevance: 'red-herring' },
  ],
  findings: buildFindings(44, {
    anterior: {
      // Perennial disease: milder than a seasonal flare. Fine tarsal papillae, chemosis and stringy
      // mucus in both eyes; no follicles, no node; cornea clear and tear film stable.
      OD: { conjunctiva: ['diffuse-injection', 'papillae', 'chemosis', 'discharge-stringy'] },
      OS: { conjunctiva: ['diffuse-injection', 'papillae', 'chemosis', 'discharge-stringy'] },
    },
    external: { redEye: ['OD', 'OS'], tearing: ['OD', 'OS'] },
  }),
  essentialTests: ['slit-lamp'],
  helpfulTests: ['visual-acuity', 'fluorescein'],
  diagnosis: 'allergic-conjunctivitis',
  differentials: ['viral-conjunctivitis', 'dry-eye', 'episcleritis', 'bacterial-conjunctivitis'],
  urgency: 'routine',
  management:
    'Stop the decongestant drops: used for months they cause rebound redness of their own. Start a dual-acting antihistamine/mast-cell stabiliser drop (e.g. olopatadine once or twice daily) and use it all year, not only on bad days, with refrigerated preservative-free lubricants to rinse allergen off and cold compresses for flares. At work: close-fitting glasses or goggles while drying and brushing, and wash hands and face before touching the eyes. Ask her GP about a nasal steroid and allergy testing; immunotherapy is an option for perennial disease. Review in 4–6 weeks; a short steroid course only under supervision, with pressure checks.',
  teachingPoints: [
    'Perennial allergic conjunctivitis runs all year, with milder signs than a seasonal flare, and is driven by indoor or workplace allergens such as animal dander and dust mite. Getting better on holiday is the clue.',
    'Itch is still the hallmark: with papillae, chemosis and stringy mucus, and no follicles or preauricular node, it is allergy, not a virus.',
    'Ask what drops they are already using: months of over-the-counter decongestant drops cause rebound redness (conjunctivitis medicamentosa) that keeps the eye red even when the allergy is controlled.',
    'Dry eye burns rather than itches and breaks up fast on fluorescein; here the tear film is stable and the cornea clear.',
    'Treat to the pattern: a daily dual-acting drop through the whole year, plus allergen avoidance at the source.',
  ],
  redFlags: [
    'Eczema of the lids with corneal staining or reduced vision (atopic keratoconjunctivitis).',
    'Self-treating with steroid drops (raised pressure, cataract, herpes flare).',
  ],
  sources: [
    'https://eyewiki.aao.org/Allergic_Conjunctivitis',
    'https://eyewiki.aao.org/Conjunctivitis_Medicamentosa',
  ],
};

export default allergicConjGroomerCase;

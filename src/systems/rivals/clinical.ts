/**
 * The clinical reasoning behind colleagues' slips. Pure data + helpers, no services.
 *
 * - DECISIVE: per diagnosis, the tests whose findings define it. Skipping one of these means the
 *   diagnosis cannot be made, so a skip only ever "misleads" through a curated CONTRASTS entry
 *   marked `skip: true` (a confusion that is genuinely made without that test).
 * - CONTRASTS: per diagnosis, its classic mimics and the finding that separates the two
 *   (taken from the case authors' teaching points). Every wrong call carries one of these.
 */
import {
  TEST_CATALOG, formatSnellen, testText,
  type ClinicalCase, type Diagnosis, type DiagnosisId, type Eye, type Locale, type TestId,
} from '@core';
import { CONTRASTS_HE, SKIP_LESSON_DX_HE } from './clinical.he';

export interface Contrast {
  mimic: DiagnosisId;
  /** The test whose findings separate the two. */
  test: TestId;
  /** One line: what separates the diagnosis from the mimic. `{iop}` is filled from the case. */
  finding: string;
  /** True when skipping `test` genuinely leads clinicians to call the mimic instead. */
  skip?: true;
}

/** Tests that define each diagnosis: without them it cannot reasonably be called. */
export const DECISIVE: Record<DiagnosisId, TestId[]> = {
  'acute-angle-closure': ['tonometry', 'slit-lamp'],
  'allergic-conjunctivitis': ['slit-lamp'],
  'anterior-uveitis': ['slit-lamp'],
  'bacterial-conjunctivitis': ['slit-lamp'],
  'cataract': ['slit-lamp'],
  'corneal-abrasion': ['fluorescein', 'slit-lamp'],
  'corneal-foreign-body': ['slit-lamp'],
  'dry-eye': ['slit-lamp', 'fluorescein'],
  'herpes-zoster-ophthalmicus': ['slit-lamp'],
  'hsv-keratitis': ['fluorescein', 'slit-lamp'],
  'keratoconus': ['keratometry', 'retinoscopy'],
  'microbial-keratitis': ['slit-lamp', 'fluorescein'],
  'poag': ['ophthalmoscopy', 'tonometry', 'visual-fields'],
  'pterygium': ['slit-lamp'],
  'subconjunctival-hemorrhage': ['slit-lamp'],
  'viral-conjunctivitis': ['slit-lamp'],
  'brvo': ['ophthalmoscopy'],
  'crao': ['ophthalmoscopy'],
  'crvo': ['ophthalmoscopy'],
  'central-serous': ['ophthalmoscopy'],
  'diabetic-macular-edema': ['ophthalmoscopy'],
  'dry-amd': ['ophthalmoscopy'],
  'healthy-eyes': ['ophthalmoscopy'],
  'hypertensive-retinopathy': ['ophthalmoscopy'],
  'npdr': ['ophthalmoscopy'],
  'pdr': ['ophthalmoscopy'],
  'pvd': ['ophthalmoscopy'],
  'retinal-detachment': ['ophthalmoscopy'],
  'retinal-tear': ['ophthalmoscopy'],
  'wet-amd': ['ophthalmoscopy'],
  'accommodative-esotropia': ['cover-test', 'retinoscopy', 'motility'],
  'amblyopia': ['visual-acuity', 'retinoscopy', 'cover-test'],
  'cn3-palsy': ['pupils', 'motility'],
  'cn4-palsy': ['cover-test', 'motility'],
  'cn6-palsy': ['motility', 'cover-test'],
  'congenital-color-deficiency': ['color-vision'],
  'convergence-insufficiency': ['convergence', 'cover-test'],
  'giant-cell-arteritis': ['ophthalmoscopy'],
  'homonymous-hemianopia': ['visual-fields'],
  'horner-syndrome': ['pupils'],
  'hyperopia': ['retinoscopy'],
  'myopia': ['retinoscopy'],
  'optic-neuritis': ['color-vision'],
  'papilledema': ['ophthalmoscopy'],
  'pituitary-adenoma': ['visual-fields'],
  'presbyopia': ['phoropter'],
  'blepharitis': ['slit-lamp'],
  'hordeolum': ['slit-lamp'],
  'chalazion': ['slit-lamp'],
  'pinguecula': ['slit-lamp'],
  'episcleritis': ['slit-lamp'],
  'ocular-hypertension': ['tonometry', 'ophthalmoscopy', 'visual-fields'],
  'normal-tension-glaucoma': ['ophthalmoscopy', 'tonometry', 'visual-fields'],
  'astigmatism': ['retinoscopy'],
  'anisometropia': ['phoropter'],
  'intermittent-exotropia': ['cover-test'],
  'adie-pupil': ['pupils', 'motility'],
};

/** Is it safe to skip `test` and still reach the diagnosis? Unknown diagnoses: only non-essential tests. */
export function canSkipAndStillDiagnose(kase: ClinicalCase, test: TestId): boolean {
  const decisive = DECISIVE[kase.diagnosis];
  if (!decisive) return !kase.essentialTests.includes(test);
  return !decisive.includes(test);
}

const C = (mimic: DiagnosisId, test: TestId, finding: string, skip?: true): Contrast => ({ mimic, test, finding, ...(skip ? { skip } : {}) });

export const CONTRASTS: Record<DiagnosisId, Contrast[]> = {
  'acute-angle-closure': [
    C('anterior-uveitis', 'tonometry', 'The pressure separates them: {iop} here. Uveitis gives a small pupil and normal or low pressure; angle closure a mid-dilated, fixed pupil and very high pressure.', true),
  ],
  'anterior-uveitis': [
    C('acute-angle-closure', 'slit-lamp', 'Cells, flare and a small, sometimes irregular pupil are uveitis; angle closure gives a mid-dilated, fixed pupil, a shallow chamber and very high pressure.'),
    C('microbial-keratitis', 'slit-lamp', 'A clear cornea with no stromal infiltrate, plus cells and flare in the chamber, makes it uveitis rather than keratitis.'),
  ],
  'allergic-conjunctivitis': [
    C('viral-conjunctivitis', 'slit-lamp', 'Itch with papillae and chemosis and no preauricular node is allergy; follicles plus a tender node point to a virus.'),
    C('bacterial-conjunctivitis', 'slit-lamp', 'Itch, papillae and watery discharge in both eyes point to allergy; mucopurulent discharge with lids stuck shut is bacterial.'),
  ],
  'bacterial-conjunctivitis': [
    C('viral-conjunctivitis', 'slit-lamp', 'Mucopurulent discharge with lids stuck shut and no preauricular node is bacterial; watery discharge, follicles and a node are viral.'),
    C('allergic-conjunctivitis', 'slit-lamp', 'Itch is the hallmark of allergy; pus with lids stuck shut is infective, even with a little itch.'),
  ],
  'cataract': [
    C('dry-amd', 'slit-lamp', 'The lens opacity, a dull red reflex and straight lines on the Amsler grid point to cataract rather than macular disease.'),
    C('myopia', 'pinhole', 'Pinhole stalls at the best-corrected level and never reaches normal acuity, so the loss is not just refractive: the myopic shift comes from nuclear sclerosis.'),
  ],
  'corneal-abrasion': [
    C('corneal-foreign-body', 'slit-lamp', 'A clean epithelial defect with nothing embedded, and nothing under the everted upper lid, is an abrasion.'),
    C('microbial-keratitis', 'slit-lamp', 'A clean staining defect over a clear stroma is an abrasion; a white infiltrate under it means infection.'),
  ],
  'corneal-foreign-body': [
    C('corneal-abrasion', 'slit-lamp', 'Staining alone looks like an abrasion; the embedded fragment and its rust ring at the slit lamp make it a foreign body, and change the plan.'),
  ],
  'dry-eye': [
    C('allergic-conjunctivitis', 'fluorescein', 'Burning without itch, no papillae or follicles, and a tear break-up time under 10 seconds point to dry eye, not allergy.'),
    C('viral-conjunctivitis', 'slit-lamp', 'No follicles, no discharge and no preauricular node, but a fast tear break-up: a tear-film problem, not an infection.'),
  ],
  'herpes-zoster-ophthalmicus': [
    C('hsv-keratitis', 'fluorescein', 'Zoster pseudodendrites are raised, stain poorly and lack terminal bulbs; a dermatomal rash that respects the midline completes the picture.'),
    C('anterior-uveitis', 'slit-lamp', 'The dermatomal rash and Hutchinson sign say zoster; any uveitis here is part of the zoster, not a separate disease.'),
  ],
  'hsv-keratitis': [
    C('viral-conjunctivitis', 'fluorescein', 'A branching dendrite with terminal bulbs that stains with fluorescein is herpes simplex; adenovirus gives follicles and a node, not a dendrite.', true),
    C('corneal-abrasion', 'fluorescein', 'A branching dendrite with terminal bulbs, and reduced corneal sensation, is herpes simplex, not a scratch.'),
  ],
  'keratoconus': [
    C('astigmatism', 'keratometry', 'Irregular, distorted keratometry mires and a scissors reflex separate keratoconus from regular astigmatism; spectacles cannot fully correct it.'),
    C('myopia', 'retinoscopy', 'A scissors reflex and best-corrected acuity that stays reduced in spectacles point to an irregular cornea, not simple myopia.'),
  ],
  'microbial-keratitis': [
    C('corneal-abrasion', 'slit-lamp', 'A white stromal infiltrate under a staining defect in a contact lens wearer is microbial keratitis until proven otherwise; a plain abrasion has a clear stroma.'),
    C('hsv-keratitis', 'fluorescein', 'Herpes simplex gives a branching dendrite with terminal bulbs; a dense white stromal infiltrate in a lens wearer is bacterial until proven otherwise.'),
  ],
  'poag': [
    C('normal-tension-glaucoma', 'tonometry', 'The pressure separates them: {iop} here. Normal-tension glaucoma is glaucomatous damage with pressure always 21 mmHg or below.', true),
    C('ocular-hypertension', 'ophthalmoscopy', 'Ocular hypertension is raised pressure with a healthy nerve and field; rim thinning with a matching arcuate defect makes it glaucoma.'),
  ],
  'pterygium': [
    C('pinguecula', 'slit-lamp', 'A pterygium crosses the limbus onto the cornea; a pinguecula stays on the conjunctiva.'),
  ],
  'subconjunctival-hemorrhage': [
    C('bacterial-conjunctivitis', 'slit-lamp', 'Flat, sharply edged blood with no discharge, normal vision and no pain is a subconjunctival haemorrhage: no inflammation, no infection.'),
    C('episcleritis', 'slit-lamp', 'Blood under the conjunctiva is flat and sharply edged; episcleritis is a sector of engorged vessels that blanch with phenylephrine.'),
  ],
  'viral-conjunctivitis': [
    C('bacterial-conjunctivitis', 'slit-lamp', 'Follicles, watery discharge and a tender preauricular node after a cold are adenoviral; bacterial gives mucopurulent discharge and no node.'),
    C('allergic-conjunctivitis', 'slit-lamp', 'Itch and papillae point to allergy; follicles and a tender preauricular node point to a virus.'),
  ],
  'brvo': [
    C('crvo', 'ophthalmoscopy', 'The haemorrhages fan out in a wedge from an AV crossing and stop at the horizontal raphe; all four quadrants would be CRVO.'),
    C('hypertensive-retinopathy', 'ophthalmoscopy', 'Bilateral AV nicking says chronic hypertension, but a one-eyed sectoral bleed says vein occlusion.'),
  ],
  'crao': [
    C('crvo', 'ophthalmoscopy', 'CRAO is a pale, whitened retina with a cherry-red spot and box-carred arterioles; CRVO is haemorrhages everywhere ("blood and thunder").'),
    C('retinal-detachment', 'ophthalmoscopy', 'A detachment is a grey, elevated retina behind a curtain; here the retina is flat, white and bloodless with a cherry-red spot.'),
  ],
  'crvo': [
    C('brvo', 'ophthalmoscopy', 'Haemorrhages in all four quadrants with dilated, tortuous veins are CRVO; a sectoral wedge that respects the horizontal raphe is BRVO.'),
    C('hypertensive-retinopathy', 'ophthalmoscopy', 'CRVO is one eye with dilated, tortuous veins and haemorrhages everywhere; hypertensive retinopathy is bilateral.'),
  ],
  'central-serous': [
    C('hyperopia', 'amsler', 'A new small hyperopic shift with Amsler distortion is fluid under the macula, not a reason to just prescribe glasses: look for the serous dome.'),
    C('optic-neuritis', 'pupils', 'No pain on eye movement, no RAPD and colours mostly preserved separate central serous from optic neuritis.'),
  ],
  'diabetic-macular-edema': [
    C('npdr', 'ophthalmoscopy', 'Hard exudates in a ring around leaking microaneurysms near the fovea, with a pinhole that does not help, mean the macula is involved: macular oedema, not NPDR alone.'),
    C('wet-amd', 'ophthalmoscopy', 'Wet AMD brings sudden distortion and subretinal blood without a diabetic background; circinate exudates in a diabetic mean macular oedema.'),
  ],
  'dry-amd': [
    C('wet-amd', 'ophthalmoscopy', 'Drusen and atrophy with no fluid or blood is dry AMD; sudden distortion with subretinal blood signals conversion to wet.'),
    C('cataract', 'ophthalmoscopy', 'Cataract dims vision evenly; drusen and atrophy at the macula are what explain this central loss.'),
  ],
  'healthy-eyes': [
    C('pvd', 'ophthalmoscopy', 'Long-standing, unchanged floaters with a normal dilated exam are physiological; a PVD brings new floaters, often with flashes, and a Weiss ring.'),
    C('retinal-tear', 'ophthalmoscopy', 'A normal dilated peripheral exam with no pigment in the vitreous excludes a tear: restraint is a skill.'),
  ],
  'hypertensive-retinopathy': [
    C('papilledema', 'ophthalmoscopy', 'Bilateral disc swelling with flame haemorrhages, cotton-wool spots and a macular star: take the blood pressure before you assume raised intracranial pressure.'),
    C('npdr', 'ophthalmoscopy', 'Flame haemorrhages, cotton-wool spots and AV nicking are the hypertensive signature; diabetic retinopathy favours microaneurysms and dot-blot haemorrhages.'),
  ],
  'npdr': [
    C('pdr', 'ophthalmoscopy', 'No new vessels on the disc or elsewhere means non-proliferative: check the disc and the arcades before you call it.'),
    C('diabetic-macular-edema', 'ophthalmoscopy', 'Exudates away from the fovea are not macular oedema; centre-involving thickening is what changes the plan.'),
  ],
  'pdr': [
    C('npdr', 'ophthalmoscopy', 'New vessels at the disc with a vitreous haemorrhage make it proliferative, high-risk disease: treatment within days.'),
    C('pvd', 'ophthalmoscopy', 'A young type 1 diabetic with sudden ink-like floaters has a bleed from new vessels until proven otherwise; PVD is the older patient\'s story.'),
  ],
  'pvd': [
    C('retinal-tear', 'ophthalmoscopy', 'A Weiss ring with no break on a dilated peripheral exam and no pigment in the vitreous is a PVD; you can only call it after looking for a tear.'),
    C('retinal-detachment', 'ophthalmoscopy', 'No curtain, full fields and normal acuity separate a PVD from a detachment.'),
  ],
  'retinal-detachment': [
    C('pvd', 'ophthalmoscopy', 'A curtain-like field loss over elevated retina makes it a detachment; PVD alone has no field defect.'),
    C('retinal-tear', 'ophthalmoscopy', 'A tear with a rising shadow and a field defect has already become a detachment, and that sets the clock: macula-on goes to the surgeon today.'),
  ],
  'retinal-tear': [
    C('pvd', 'ophthalmoscopy', 'You cannot call "just a PVD" without a dilated peripheral exam: pigment in the vitreous (Shafer sign) means a retinal break until proven otherwise.', true),
    C('retinal-detachment', 'ophthalmoscopy', 'No curtain and full fields: this is a tear, not yet a detachment. That distinction sets the clock.'),
  ],
  'wet-amd': [
    C('dry-amd', 'ophthalmoscopy', 'New distortion with blood under the macula is wet AMD: dry AMD declines over years, wet changes over days.'),
    C('central-serous', 'ophthalmoscopy', 'Central serous strikes younger, stressed patients and makes a clear serous blister, not haemorrhage beside drusen.'),
  ],
  'accommodative-esotropia': [
    C('cn6-palsy', 'motility', 'Full abduction in both eyes makes the turn comitant; an abduction deficit with a bigger turn at distance would point to a sixth-nerve palsy.'),
  ],
  'amblyopia': [
    C('anisometropia', 'visual-acuity', 'Best-corrected acuity that stays reduced in one eye, even with the full prescription, is what makes this amblyopia rather than anisometropia alone.', true),
    C('accommodative-esotropia', 'cover-test', 'Orthophoria on the cover test separates refractive (anisometropic) amblyopia from strabismic amblyopia.'),
  ],
  'cn3-palsy': [
    C('horner-syndrome', 'pupils', 'Horner gives a SMALL pupil and mild ptosis; a third-nerve palsy gives a BIG, poorly reactive pupil, marked ptosis and an eye down and out.'),
    C('adie-pupil', 'motility', 'An Adie pupil has no motility deficit; ptosis with an eye down and out means the third nerve.'),
  ],
  'cn4-palsy': [
    C('cn3-palsy', 'cover-test', 'A hypertropia worse in opposite gaze and on tilting the head to the same side (Parks three-step) is a superior oblique palsy; CN III gives ptosis and an eye down and out.'),
    C('cn6-palsy', 'motility', 'A vertical deviation that changes with head tilt is CN IV; a sixth-nerve palsy gives a horizontal esotropia with an abduction deficit.'),
  ],
  'cn6-palsy': [
    C('cn3-palsy', 'motility', 'Normal pupils and lids, with full adduction, elevation and depression, keep this an isolated sixth-nerve palsy.'),
    C('cn4-palsy', 'cover-test', 'Horizontal diplopia worse at distance with an abduction deficit is CN VI; a fourth-nerve palsy gives vertical diplopia, worse looking down.'),
  ],
  'congenital-color-deficiency': [
    C('optic-neuritis', 'color-vision', 'Congenital colour deficiency is bilateral, symmetric and stable with normal acuity, pupils and fundus; acquired loss is asymmetric and changing, often with an RAPD.'),
  ],
  'convergence-insufficiency': [
    C('hyperopia', 'convergence', 'A receded near point of convergence with a larger exophoria at near is convergence insufficiency; latent hyperopia shows plus on retinoscopy and a near esophoria.'),
    C('intermittent-exotropia', 'cover-test', 'Intermittent exotropia breaks into a visible tropia, usually at distance first; convergence insufficiency stays a phoria held with effort at near.'),
  ],
  'giant-cell-arteritis': [
    C('crao', 'ophthalmoscopy', 'CRAO gives retinal whitening with a cherry-red spot; here the retina is normal and the disc is chalky-white and swollen (arteritic AION).'),
    C('optic-neuritis', 'ophthalmoscopy', 'Jaw claudication, scalp tenderness and a chalky-white swollen disc over 50 mean giant cell arteritis; optic neuritis is a younger patient with pain on eye movement.'),
  ],
  'homonymous-hemianopia': [
    C('pituitary-adenoma', 'visual-fields', 'The same side missing in both eyes is homonymous, so the lesion is behind the chiasm; a pituitary lesion gives a gradual bitemporal defect.'),
    C('crao', 'visual-fields', 'CRAO and retinal detachment take vision from one eye; covering each eye in turn shows both eyes share the missing half.'),
  ],
  'horner-syndrome': [
    C('adie-pupil', 'pupils', 'Anisocoria greater in the dark means the small pupil is abnormal (Horner); an Adie pupil is the large one and reacts poorly to light.'),
    C('cn3-palsy', 'pupils', 'CN III palsy gives a BIG pupil with marked ptosis and a motility deficit; Horner gives a small pupil and mild ptosis.'),
  ],
  'hyperopia': [
    C('presbyopia', 'retinoscopy', 'With-motion on retinoscopy, and more plus once accommodation is relaxed, reveal latent hyperopia; uncorrected hyperopia lowers the amplitude and mimics early presbyopia.'),
    C('convergence-insufficiency', 'cover-test', 'A small near esophoria fits accommodative effort; convergence insufficiency gives a near exophoria with a receded near point.'),
  ],
  'myopia': [
    C('astigmatism', 'retinoscopy', 'The reflex neutralises with minus sphere and little cylinder, and pinhole clears the blur: this is spherical myopia.'),
    C('keratoconus', 'keratometry', 'Regular, low corneal cylinder with clean mires argues against keratoconus; a scissors reflex or irregular mires would change that.'),
  ],
  'optic-neuritis': [
    C('central-serous', 'pupils', 'An RAPD and red desaturation point to the optic nerve; central serous gives Amsler distortion and a serous blister, with no RAPD.'),
    C('papilledema', 'pupils', 'Optic neuritis is one eye, painful to move, with an RAPD; papilloedema is bilateral disc swelling with normal acuity early and no RAPD.'),
  ],
  'papilledema': [
    C('optic-neuritis', 'ophthalmoscopy', 'Bilateral disc swelling with normal acuity early and no RAPD is papilloedema; optic neuritis is one eye, painful to move, with an RAPD.'),
    C('hypertensive-retinopathy', 'ophthalmoscopy', 'Always take the blood pressure with bilateral disc swelling: a normal reading rules out malignant hypertension as the cause.'),
  ],
  'pituitary-adenoma': [
    C('poag', 'visual-fields', 'Bitemporal loss respecting the VERTICAL midline points to the chiasm; glaucoma loss respects the horizontal midline and comes with cupping.'),
    C('homonymous-hemianopia', 'visual-fields', 'Bitemporal defects mean the chiasm; homonymous defects (the same side in both eyes) mean a lesion behind it.'),
  ],
  'presbyopia': [
    C('hyperopia', 'phoropter', 'Normal distance acuity with near blur that clears fully with a small reading add in the mid-forties is presbyopia; latent hyperopia shows more plus once accommodation is relaxed.'),
    C('cataract', 'slit-lamp', 'Clear lenses and a symmetric near blur that a reading add fully fixes is presbyopia, not cataract.'),
  ],
  'blepharitis': [
    C('dry-eye', 'slit-lamp', 'Worst on waking, with crusts and collarettes at the lash roots, is blepharitis; evaporative dry eye is worst at the end of the day, and here the tear break-up time is normal.'),
    C('allergic-conjunctivitis', 'slit-lamp', 'Itch along the lid margin with scurf at the lash roots is blepharitis; allergy itches the eye itself, with papillae and chemosis, and this conjunctiva is white and quiet.'),
    C('bacterial-conjunctivitis', 'slit-lamp', 'Dry crusts on the lashes, no pus and a white conjunctiva: a chronic lid-margin disease, not an infective conjunctivitis.'),
  ],
  'hordeolum': [
    C('chalazion', 'slit-lamp', 'Acute, tender and pointing at the lash line with a yellow head is a stye; a chalazion is firm, painless and quiet within the tarsus, and grows over weeks.'),
    C('herpes-zoster-ophthalmicus', 'slit-lamp', 'One tender lump at the lash line with normal skin around it is a stye; zoster brings a painful vesicular rash over a dermatome that stops at the midline.'),
    C('bacterial-conjunctivitis', 'slit-lamp', 'The redness stays on one tender lid lump; a white conjunctiva with no discharge rules out conjunctivitis.'),
  ],
  'chalazion': [
    C('hordeolum', 'slit-lamp', 'A firm, painless, quiet nodule within the tarsus that has sat there for weeks is a chalazion; a stye is hot, tender and points at the lash line.'),
    C('blepharitis', 'slit-lamp', 'One discrete, firm lump in the tarsus is a chalazion; blepharitis is diffuse crusting and redness along both lid margins.'),
  ],
  'pinguecula': [
    C('pterygium', 'slit-lamp', 'The yellow-white nodule stops at the limbus: a pinguecula stays on the conjunctiva, while a pterygium crosses onto the cornea and can induce astigmatism.'),
    C('episcleritis', 'slit-lamp', 'A stable yellow nodule at 3 or 9 o\'clock with no redness is a pinguecula; episcleritis is a tender, salmon-pink sector of engorged vessels with no nodule.'),
  ],
  'episcleritis': [
    C('anterior-uveitis', 'slit-lamp', 'A quiet anterior chamber, no photophobia and a normal pupil make it episcleritis; uveitis gives cells and flare, a small pupil and light sensitivity.'),
    C('subconjunctival-hemorrhage', 'slit-lamp', 'Engorged vessels in a salmon-pink sector that blanch with phenylephrine are episcleritis; a subconjunctival haemorrhage is flat blood with sharp edges.'),
    C('viral-conjunctivitis', 'slit-lamp', 'A sector of redness with no discharge, no follicles and no preauricular node is episcleritis, not conjunctivitis.'),
  ],
  'ocular-hypertension': [
    C('healthy-eyes', 'tonometry', 'Healthy discs and full fields, but the pressure is {iop}: consistently above 21 mmHg with open angles is ocular hypertension, a risk factor to monitor, not a clean bill of health.', true),
    C('poag', 'ophthalmoscopy', 'Pressure alone is not glaucoma: symmetric C/D 0.35 with intact rims and a full field make it ocular hypertension. Call POAG only with rim thinning and a matching field defect.', true),
    C('normal-tension-glaucoma', 'tonometry', 'The pressure separates them: {iop} here, with a healthy nerve. Normal-tension glaucoma is the reverse: a damaged nerve with pressure never above 21 mmHg.'),
  ],
  'normal-tension-glaucoma': [
    C('poag', 'tonometry', 'The pressure separates them: {iop}, never above 21 mmHg on repeated readings with a normal corneal thickness. Glaucomatous cupping at that pressure is normal-tension glaucoma.', true),
    C('ocular-hypertension', 'ophthalmoscopy', 'Ocular hypertension is a high pressure with a healthy nerve; here the pressure is normal and the disc shows rim thinning with a disc haemorrhage.'),
    C('pituitary-adenoma', 'visual-fields', 'An arcuate defect that respects the HORIZONTAL midline, with matching cupping, is glaucoma; a chiasmal lesion gives bitemporal loss along the vertical midline and pallor out of proportion to cupping.'),
    C('giant-cell-arteritis', 'ophthalmoscopy', 'Giant cell arteritis takes vision suddenly, with a chalky-white swollen disc, jaw claudication and scalp tenderness; here the disc is cupped, not swollen, and the loss crept in silently.'),
  ],
  'astigmatism': [
    C('keratoconus', 'keratometry', 'Regular, orthogonal K readings under 47 D with clean mires and a crisp retinoscopy reflex mean regular astigmatism; keratoconus gives irregular mires, a scissors reflex and rising oblique cylinder.'),
    C('myopia', 'retinoscopy', 'The two principal meridians neutralise at different powers, one in front of the retina and one behind: mixed astigmatism with a spherical equivalent near plano, which no sphere can fix.'),
    C('amblyopia', 'visual-acuity', 'Both eyes reach 20/16 with the full cylinder in place, so the blur is purely optical; in amblyopia best-corrected acuity stays reduced.'),
  ],
  'anisometropia': [
    C('amblyopia', 'visual-acuity', 'Best-corrected acuity is 20/16 in each eye: anisometropia without amblyopia. In amblyopia the weaker eye stays below 20/20 even with the right lenses in place.'),
    C('keratoconus', 'keratometry', 'Identical, regular K readings in both eyes mean the difference is axial (one eye is longer), not an irregular cornea.'),
    C('cataract', 'phoropter', 'Each eye refracts to 20/16 with clear media: the imbalance is refractive, not a lens opacity.'),
  ],
  'intermittent-exotropia': [
    C('convergence-insufficiency', 'cover-test', 'Larger at distance (an intermittent exotropia) than at near (a small exophoria), with a normal near point: divergence excess. Convergence insufficiency is the mirror image, larger at near with a receded near point.'),
    C('cn3-palsy', 'motility', 'Full, comitant versions with no ptosis and normal pupils rule out a third-nerve palsy; an acquired palsy gives an incomitant deviation, often with ptosis and a big pupil.'),
    C('accommodative-esotropia', 'cover-test', 'The eye drifts OUT on the cover test, not in, and there is no significant hyperopia to drive a turn inwards: this is not an accommodative esotropia.'),
    C('amblyopia', 'visual-acuity', 'Equal 20/20 acuity in each eye means no amblyopia: the child is binocular whenever the eyes are aligned.'),
  ],
  'adie-pupil': [
    C('cn3-palsy', 'motility', 'No ptosis and full eye movements: a big pupil on its own, with light-near dissociation, is a tonic (Adie) pupil. A third-nerve palsy that dilates the pupil brings ptosis, a motility deficit and usually headache.'),
    C('horner-syndrome', 'pupils', 'Anisocoria greater in the LIGHT means the big pupil is the abnormal one (parasympathetic): Adie. Horner is the small pupil, with anisocoria greater in the dark and mild ptosis.'),
    C('healthy-eyes', 'pupils', 'Physiological anisocoria is under 1 mm, equal in light and dark, with brisk reactions; here it is 3 mm in the light with a slow, segmental light response and light-near dissociation.'),
  ],
};

// ───────────────────────── Urgency

const TIMING = /\b(today|stroke|same[- ]day|within (\d|a day|hours|days|weeks|24)|immediately|minutes|days, not months)\b/i;
const TIMING_HE = /(היום|מיידי|מיידית|באותו יום|תוך (יום|ימים|שעות|שבוע|דקות|\d)|חירום|שבץ)/;

/** Why the patient's urgency was what it was: a timing teaching point from the case, else a plain statement. */
export function urgencyLesson(kase: ClinicalCase, dxName: string, needed: string, locale: Locale = 'en'): string {
  const he = locale === 'he';
  const tp = kase.teachingPoints.find((t) => (he ? TIMING_HE : TIMING).test(t) && t.length <= 260);
  if (tp) return tp;
  return he ? `דחיפות היא חלק מהאבחנה. אצל מטופל עם ${dxName}: ${needed}.` : `Urgency is part of the diagnosis: ${dxName} needs ${needed}.`;
}

// ───────────────────────── Case findings in words

const EYE_WORD: Record<Eye, string> = { OD: 'right', OS: 'left' };
const EYE_WORD_HE: Record<Eye, string> = { OD: 'ימין', OS: 'שמאל' };

/** "56 mmHg in the right eye" / "24 and 22 mmHg" — or null when the case has no pressures. */
export function iopPhrase(kase: ClinicalCase, locale: Locale = 'en'): string | null {
  const iop = kase.findings?.iop;
  if (!iop || typeof iop.OD !== 'number' || typeof iop.OS !== 'number') return null;
  const he = locale === 'he';
  if (Math.abs(iop.OD - iop.OS) >= 5) {
    const eye: Eye = iop.OD > iop.OS ? 'OD' : 'OS';
    return he ? `${iop[eye]} mmHg בעין ${EYE_WORD_HE[eye]}` : `${iop[eye]} mmHg in the ${EYE_WORD[eye]} eye`;
  }
  if (iop.OD === iop.OS) return he ? `${iop.OD} mmHg בשתי העיניים` : `${iop.OD} mmHg in both eyes`;
  return he ? `${iop.OD} ו-${iop.OS} mmHg` : `${iop.OD} and ${iop.OS} mmHg`;
}

/** The worse eye's best-corrected acuity, e.g. { eye: 'right', snellen: '20/400' }. */
export function worseAcuity(kase: ClinicalCase, locale: Locale = 'en'): { eye: string; snellen: string; logmar: number } | null {
  const va = kase.findings?.va;
  if (!va?.OD || !va?.OS || typeof va.OD.bestCorrected !== 'number' || typeof va.OS.bestCorrected !== 'number') return null;
  const eye: Eye = va.OD.bestCorrected >= va.OS.bestCorrected ? 'OD' : 'OS';
  const logmar = va[eye].bestCorrected;
  const sn = formatSnellen(logmar);
  const he = locale === 'he';
  return { eye: he ? EYE_WORD_HE[eye] : EYE_WORD[eye], snellen: sn === 'CF' ? (he ? 'ספירת אצבעות' : 'count fingers') : sn, logmar };
}

function fill(text: string, kase: ClinicalCase, locale: Locale): string {
  return text.replace('{iop}', iopPhrase(kase, locale) ?? (locale === 'he' ? 'לחץ שנמדד' : 'a measured pressure'));
}

/** Contrasts for this case whose mimic is one of its listed differentials. */
export function contrastsFor(kase: ClinicalCase, locale: Locale = 'en'): Contrast[] {
  const listed = new Set(kase.differentials);
  return (CONTRASTS[kase.diagnosis] ?? [])
    .filter((c) => c.mimic !== kase.diagnosis && listed.has(c.mimic))
    .map((c) => ({ ...c, finding: fill((locale === 'he' && CONTRASTS_HE[`${kase.diagnosis}>${c.mimic}`]) || c.finding, kase, locale) }));
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);

/**
 * The lesson that separates `kase.diagnosis` from `mimic`. Curated first; then a teaching point
 * from the case that names the mimic; then the diagnosis' key findings; then the first teaching point.
 */
export function separatingLesson(
  kase: ClinicalCase,
  mimic: DiagnosisId,
  ctx: { diagnosisName(id: string): string; diagnosis?(id: string): Diagnosis | undefined; locale?: Locale },
): { finding: string; test?: TestId } {
  const locale = ctx.locale ?? 'en';
  const curated = contrastsFor(kase, locale).find((c) => c.mimic === mimic);
  if (curated) return { finding: curated.finding, test: curated.test };
  const m = ctx.diagnosis?.(mimic);
  const names = [ctx.diagnosisName(mimic), ...(m?.aka ?? [])].map((n) => n.toLowerCase());
  const tp = kase.teachingPoints.find((t) => {
    const lt = t.toLowerCase();
    return names.some((n) => n.length >= 3 && lt.includes(n)) || words(ctx.diagnosisName(mimic)).some((w) => w.length >= 6 && lt.includes(w));
  });
  if (tp) return { finding: tp };
  const kf = ctx.diagnosis?.(kase.diagnosis)?.keyFindings?.[0];
  if (kf) return { finding: locale === 'he' ? `${ctx.diagnosisName(kase.diagnosis)} מזוהה לפי הממצא הבא: ${kf}` : `${ctx.diagnosisName(kase.diagnosis)} is marked by ${lowerFirst(kf)}.` };
  return { finding: kase.teachingPoints[0] ?? (locale === 'he' ? 'תנו לממצאים, לא לרושם הראשוני, לקבוע את האבחנה.' : 'Let the findings, not the first impression, make the diagnosis.') };
}

export function lowerFirst(s: string): string {
  if (!s) return s;
  // Keep acronyms and proper nouns ("IOP", "Amsler", "RAPD") as they are.
  if (/^[A-Z]{2,}/.test(s) || /^(Amsler|Ishihara|Goldmann|Parks|Hutchinson|Shafer|Weiss)\b/.test(s)) return s;
  return s[0]!.toLowerCase() + s.slice(1);
}

/** Test names mid-sentence, keeping proper nouns capitalised ("Amsler grid", "slit lamp"). */
export function testNameInline(t: TestId, locale: Locale = 'en'): string {
  if (locale === 'he') return testText(t, 'he').name;
  const name = TEST_CATALOG[t]?.name ?? t;
  return name
    .split(' ')
    .map((w) => (/^(Amsler|Goldmann|Ishihara)$/.test(w) ? w : w.toLowerCase()))
    .join(' ');
}

/** What a test's findings are called ("talked past the pupil findings"). */
const FINDINGS_NOUN: Partial<Record<TestId, string>> = {
  'pupils': 'pupil', 'ophthalmoscopy': 'fundus', 'tonometry': 'pressure', 'slit-lamp': 'slit-lamp', 'visual-fields': 'field',
  'visual-acuity': 'acuity', 'color-vision': 'colour vision', 'phoropter': 'refraction', 'cover-test': 'cover test', 'convergence': 'near point',
};
const FINDINGS_NOUN_HE: Partial<Record<TestId, string>> = {
  'pupils': 'האישונים', 'ophthalmoscopy': 'הקרקעית', 'tonometry': 'הלחץ', 'slit-lamp': 'מנורת הסדק', 'visual-fields': 'שדה הראייה',
  'visual-acuity': 'חדות הראייה', 'color-vision': 'ראיית הצבעים', 'phoropter': 'הרפרקציה', 'cover-test': 'מבחן הכיסוי', 'convergence': 'נקודת ההתכנסות',
};
export const findingsNoun = (t: TestId, locale: Locale = 'en') => (locale === 'he' ? FINDINGS_NOUN_HE[t] ?? testNameInline(t, 'he') : FINDINGS_NOUN[t] ?? testNameInline(t));

/** How a clinician says they skipped a test. */
const SKIP_PHRASE: Partial<Record<TestId, string>> = {
  'tonometry': 'the pressure check',
  'visual-acuity': 'the acuity check',
  'pinhole': 'the pinhole test',
  'amsler': 'the Amsler grid',
  'pupils': 'the pupil exam',
  'visual-fields': 'the visual fields',
  'ophthalmoscopy': 'the dilated fundus exam',
  'slit-lamp': 'the slit-lamp exam',
  'fluorescein': 'the fluorescein stain',
  'motility': 'the eye-movement check',
};
const SKIP_PHRASE_HE: Partial<Record<TestId, string>> = {
  'tonometry': 'בדיקת הלחץ',
  'visual-acuity': 'בדיקת חדות הראייה',
  'pinhole': 'בדיקת החריר',
  'amsler': 'רשת אמסלר',
  'pupils': 'בדיקת האישונים',
  'visual-fields': 'בדיקת שדה הראייה',
  'ophthalmoscopy': 'בדיקת קרקעית העין המורחבת',
  'slit-lamp': 'בדיקת מנורת הסדק',
  'fluorescein': 'צביעת הפלואורסצאין',
  'motility': 'בדיקת תנועות העיניים',
  'keratometry': 'הקרטומטריה',
};
export const skipPhrase = (t: TestId, locale: Locale = 'en') =>
  locale === 'he' ? SKIP_PHRASE_HE[t] ?? `בדיקת ${testNameInline(t, 'he')}` : SKIP_PHRASE[t] ?? `the ${testNameInline(t)}`;

/** Diagnosis-specific reasons a non-decisive test still mattered. */
const SKIP_LESSON_DX: Record<string, string> = {
  'corneal-foreign-body:ophthalmoscopy': 'Grinding is a high-velocity injury: always dilate to look for an intraocular foreign body, because a self-sealed entry wound can hide one.',
  'cn6-palsy:ophthalmoscopy': 'Always look at the discs in a sixth-nerve palsy: papilloedema makes it a false-localising sign of raised intracranial pressure.',
  'papilledema:visual-fields': 'Acuity stays normal early in papilloedema; the fields show the enlarged blind spot and any constriction that threatens sight.',
  'acute-angle-closure:pupils': 'A mid-dilated, fixed pupil is one of the signs that separates angle closure from uveitis, which gives a small pupil.',
  'anterior-uveitis:pupils': 'A small, irregular pupil from posterior synechiae supports uveitis; checking it also tells you whether to dilate to break them.',
  'cataract:visual-acuity': 'Acuity is what decides whether a cataract is visually significant and ready for surgery: the lens alone cannot tell you.',
  'dry-amd:amsler': 'The Amsler grid is the home early-warning test: new distortion is the signal that dry AMD has turned wet.',
  'wet-amd:amsler': 'The Amsler grid shows the distortion from the fluid and the scotoma under the blood, and becomes the patient\'s home monitor during treatment.',
  'central-serous:amsler': 'Amsler distortion is the clue that a small new hyperopic shift is fluid under the macula, not just a change in glasses.',
  'keratoconus:slit-lamp': 'Vogt striae, a Fleischer ring and corneal thinning at the slit lamp confirm keratoconus and show how far it has gone.',
  'viral-conjunctivitis:fluorescein': 'Always stain a red eye: a branching dendrite under cobalt blue means herpes simplex, not adenovirus, and changes the treatment.',
  'presbyopia:visual-acuity': 'Record near acuity before and after the add: it proves the blur is purely optical and that the add fixes it.',
  'astigmatism:keratometry': 'Keratometry shows the cylinder is corneal and regular (clean mires, K under 47 D): the baseline that rules out keratoconus today and catches it if the cylinder ever climbs or turns oblique.',
  'astigmatism:visual-acuity': 'Acuity with and without the cylinder proves the blur is optical: both eyes reach 20/16 corrected, so there is no meridional amblyopia.',
  'anisometropia:visual-acuity': 'Best-corrected acuity in each eye is what proves there is no amblyopia: refraction alone cannot tell anisometropia from anisometropic amblyopia.',
  'intermittent-exotropia:motility': 'Full, comitant versions with normal lids and pupils are what rule out a third-nerve palsy: never call a divergent eye benign without them.',
};

/** Why skipping a (non-decisive) test still mattered, built from the case's own findings. */
export function skipLesson(kase: ClinicalCase, test: TestId, locale: Locale = 'en'): string {
  if (locale === 'he') return skipLessonHe(kase, test);
  const specific = SKIP_LESSON_DX[`${kase.diagnosis}:${test}`];
  if (specific) return specific;
  switch (test) {
    case 'visual-acuity': {
      const va = worseAcuity(kase);
      return va && va.logmar > 0.05
        ? `Acuity is the vital sign of the eye: the ${va.eye} eye saw ${va.snellen} best-corrected, the baseline for every follow-up and part of the urgency.`
        : 'Acuity is the vital sign of the eye: record it first, every visit, as the baseline for every follow-up.';
    }
    case 'pinhole':
      return 'Pinhole separates refractive blur from disease: if it does not bring acuity back to normal, look at the media, the macula or the nerve.';
    case 'tonometry': {
      const iop = iopPhrase(kase);
      return iop ? `Measure the pressure in every eye you examine: it was ${iop} here, and only measuring tells you.` : 'Measure the pressure in every eye you examine: a silent rise is only found by measuring.';
    }
    case 'amsler':
      return 'The Amsler grid maps distortion and scotomas at the macula, and is the patient\'s home early-warning test.';
    case 'pupils': {
      const p = kase.findings?.pupils;
      if (p && p.rapd && p.rapd !== 'none') return `There was an RAPD in the ${EYE_WORD[p.rapd]} eye: objective proof of optic nerve or extensive retinal disease, found only with the swinging flashlight.`;
      return 'Check the pupils in every patient: an RAPD or an abnormal pupil changes both the diagnosis and the urgency.';
    }
    case 'visual-fields':
      return 'Fields map what the disease has taken: they localise the lesion and are the measure every follow-up is compared with.';
    case 'slit-lamp':
      return 'Every red, painful or blurred eye needs the slit lamp: the lids, cornea, chamber and lens are only really seen there.';
    case 'fluorescein':
      return 'Fluorescein under cobalt blue shows epithelial defects and dendrites that white light hides.';
    case 'ophthalmoscopy':
      return 'Look at the back of the eye: the disc and the macula explain what the front of the eye cannot.';
    default:
      return `The ${testNameInline(test)} was part of the essential work-up for this patient.`;
  }
}

function skipLessonHe(kase: ClinicalCase, test: TestId): string {
  const specific = SKIP_LESSON_DX_HE[`${kase.diagnosis}:${test}`];
  if (specific) return specific;
  switch (test) {
    case 'visual-acuity': {
      const va = worseAcuity(kase, 'he');
      return va && va.logmar > 0.05
        ? `חדות ראייה היא סימן החיים של העין: בעין ${va.eye} נמדדו ${va.snellen} בתיקון מיטבי. זה קו הבסיס לכל מעקב, וחלק מהדחיפות.`
        : 'חדות ראייה היא סימן החיים של העין: מתחילים ממנה בכל ביקור, כקו בסיס לכל מעקב.';
    }
    case 'pinhole':
      return 'חריר מפריד בין טשטוש שבירתי למחלה: אם הוא לא מחזיר חדות תקינה, בדקו את המדיה, המקולה או העצב.';
    case 'tonometry': {
      const iop = iopPhrase(kase, 'he');
      return iop ? `מדדו לחץ בכל עין שבודקים: כאן הוא היה ${iop}, ורק מדידה מגלה זאת.` : 'מדדו לחץ בכל עין שבודקים: עלייה שקטה מתגלה רק במדידה.';
    }
    case 'amsler':
      return 'רשת אמסלר ממפה עיוות וסקוטומות במקולה, והיא מבחן האזהרה הביתי של המטופל.';
    case 'pupils': {
      const p = kase.findings?.pupils;
      if (p && p.rapd && p.rapd !== 'none') return `היה RAPD בעין ${EYE_WORD_HE[p.rapd]}: הוכחה אובייקטיבית למחלה בעצב הראייה או למחלה רחבה ברשתית, שמתגלה רק בפנס מתנדנד.`;
      return 'בדקו אישונים בכל מטופל: RAPD או אישון חריג משנים גם את האבחנה וגם את הדחיפות.';
    }
    case 'visual-fields':
      return 'שדות מראים מה המחלה לקחה: הם ממקמים את הנגע, והם נקודת ההשוואה לכל מעקב.';
    case 'slit-lamp':
      return 'כל עין אדומה, כואבת או מטושטשת צריכה מנורת סדק: עפעפיים, קרנית, לשכה ועדשה נראים באמת רק שם.';
    case 'fluorescein':
      return 'פלואורסצאין באור כחול-קובלט חושף פגמי אפיתל ודנדריטים שהאור הלבן מסתיר.';
    case 'ophthalmoscopy':
      return 'הסתכלו אחורה: הדיסקה והמקולה מסבירות מה שהחלק הקדמי של העין לא יכול.';
    default:
      return `${skipPhrase(test, 'he')} הייתה חלק מהבירור החיוני של המטופל הזה.`;
  }
}

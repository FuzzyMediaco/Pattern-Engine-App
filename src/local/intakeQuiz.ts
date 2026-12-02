import { expandedIds } from './expandedInfo';
import type {
  ConfirmedDraftSpec,
  QuizHistoryEntry,
  QuizQuestionPayload,
  UnitSystem,
} from '../types/pattern';
import { catalogDesigns, catalogMeasurement, getCatalogDesign } from './catalogInfo';
import { buildIntakeSpec, constructionInfo, matchConstruction } from './intake';
import { formatLength, singleLength } from './intakeDimensions';
import { getRecipeInfo, recipeInfo } from './recipeInfo';

const groups: Record<string, string[]> = {
  'Bags and organizers': ['tote', 'backpack', 'pouch', 'roll'],
  'Toys and home': [...expandedIds('Soft toy'), ...expandedIds('Home'), 'octopus', 'plush', 'cushion', 'octoplushy', 'hi'],
  'Clothing and accessories': [
    ...expandedIds('Accessories'),
    'skirt',
    'sandy',
    'jaeger',
    'hugo',
    'sven',
    'simon',
    'teagan',
    'tamiko',
    'paco',
    'tracksuit',
    'kimono',
    'glove',
  ],
  'Custom pieces': ['panel', 'components'],
};

const quizDesigns = [...recipeInfo, ...catalogDesigns, { id: 'components', name: 'Component design' }].map((d) => ({
  id: d.id,
  label: d.id === 'octoplushy' ? 'FreeSewing Octoplushy' : d.name,
}));
const designFor = (answer: string) =>
  quizDesigns.find((d) => d.label.toLowerCase() === answer.toLowerCase())?.id ||
  matchConstruction(answer);
const later = 'Enter in measurement form';
const standard = 'Use construction defaults';
const useName = 'Use construction name';
const noNotes = 'No extra notes';
interface QuizProps {
  history: QuizHistoryEntry[];
  unitSystem: UnitSystem;
  proficiencyLevel?: number;
}

function readSpec({ history, unitSystem, proficiencyLevel }: QuizProps): ConfirmedDraftSpec {
  const answer = (step: number) => history[step - 1]?.answer || '';
  const id = designFor(answer(2));
  if (!id) throw new Error('Select a supported construction to continue.');
  const def = constructionInfo(id)!;
  const recipe = getRecipeInfo(id),
    catalog = getCatalogDesign(id);
  const fabric = answer(6) === standard ? def.fabric : answer(6);
  let spec = buildIntakeSpec(
    id,
    `${fabric} ${answer(7)} ${answer(8) === standard ? '' : answer(8)}`,
    unitSystem,
    proficiencyLevel,
    undefined,
    'quiz',
  );
  const fields = catalog?.measurements || recipe?.measurements || [];
  const scale = { ...spec.scaleMm },
    measurements = { ...spec.measurements };
  const dims = recipe?.dimensions || [];
  for (const step of [3, 4, 5]) {
    const value = answer(step);
    if (value === later || value === standard || !value) continue;
    const key = fields[step - 3];
    const catalogOption = catalog?.options[step - 3 - fields.length];
    const length = singleLength(value, unitSystem);
    if (key) {
      measurements[key] =
        catalogMeasurement(key).unit === 'degrees' ? Number.parseFloat(value) : length!;
    } else if (catalogOption && catalogOption.unit === '%') {
      spec.options = { ...spec.options, [catalogOption.key]: parseFloat(value) };
    } else if (dims[step - 3]) scale[dims[step - 3]] = length!;
    else if (step === 5 && recipe?.options[0]) {
      const opt = recipe.options[0];
      spec.options = { ...spec.options, [opt.key]: opt.unit === 'count' ? parseInt(value) : length! };
    }
  }
  const widthLabel = formatLength(scale.width, unitSystem),
    heightLabel = formatLength(scale.height, unitSystem);
  const sa = singleLength(answer(9), unitSystem);
  const nameEntry = history.find(
    (h) => h.question === 'What would you like to name this project?',
  )?.answer;
  const label = nameEntry && nameEntry !== useName ? nameEntry.slice(0, 140) : spec.objectName;
  return {
    ...spec,
    objectName: label,
    fabricType: fabric || def.fabric,
    primaryColor: answer(7) || 'Natural',
    measurements,
    scaleMm: scale,
    seamAllowanceMm: sa ?? spec.seamAllowanceMm,
    targetDimensionsSummary: catalog
      ? catalog.measurements.length
        ? 'Individual body measurements'
        : id === 'panel'
          ? 'Dimensions set per custom piece'
          : `Pattern scale ${spec.options?.size ?? 100}%`
      : `${widthLabel} wide × ${heightLabel} high${scale.depth ? ` × ${formatLength(scale.depth, unitSystem)} deep` : ''}`,
    additionalNotes: history.map((h) => `${h.question} ${h.answer}`).join('\n'),
    baseSize: answer(10) || 'Custom',
  };
}

export function nextLocalQuizStep(params: QuizProps): QuizQuestionPayload {
  const { history, unitSystem } = params;
  const level = params.proficiencyLevel ?? 4;
  const step = history.length + 1;
  const group = history[0]?.answer || '';
  const id = designFor(history[1]?.answer || '');
  const info = id ? constructionInfo(id) : undefined;
  const recipe = getRecipeInfo(id),
    catalog = getCatalogDesign(id);
  const options = (labels: string[]) => labels.map((label) => ({ label, detail: '' }));
  const ask = (question: string, rationale: string, labels: string[]): QuizQuestionPayload => ({
    step,
    question,
    rationale,
    isComplete: false,
    options: options(labels),
  });
  if (step === 1)
    return ask(
      'What would you like to sew?',
      'Choose a family to see its constructions.',
      Object.keys(groups),
    );
  if (step === 2) {
    const available = groups[group] || (designFor(group) ? [designFor(group)!] : []);
    return ask(
      'Which construction matches your project?',
      'Choose the structure first. You can change its dimensions and details.',
      quizDesigns.filter((d) => available.includes(d.id)).map((d) => d.label),
    );
  }
  if (!info || !id) throw new Error('Select a supported construction.');
  if (step >= 3 && step <= 5) {
    const fields = catalog?.measurements || recipe?.measurements || [];
    const key = fields[step - 3];
    if (key) {
      const field = catalogMeasurement(key);
      return ask(`What is the ${field.label.toLowerCase()} measurement?`, field.help, [later]);
    }
    const catalogOption = catalog?.options[step - 3 - fields.length];
    if (catalogOption?.unit === '%') {
      const values = [
        ...new Set([catalogOption.min, Number(catalogOption.value), catalogOption.max]),
      ].filter((v): v is number => typeof v === 'number');
      return ask(
        `What ${catalogOption.label.toLowerCase()} percentage should this pattern use?`,
        `Default ${catalogOption.value}%. This is the construction’s own scale setting.`,
        values.map((n) => n + '%'),
      );
    }
    const dimension = recipe?.dimensions[step - 3];
    if (dimension) {
      const nominal = info[dimension]!;
      return ask(
        `What finished ${dimension} should the ${info.name.toLowerCase()} have?`,
        `Enter a length in inches, cm or mm. Unlabelled lengths use ${unitSystem}.`,
        [0.8, 1, 1.2].map((r) => formatLength(nominal * r, unitSystem)),
      );
    }
    if (step === 5 && recipe?.options[0]) {
      const opt = recipe.options[0];
      const nums = [...new Set([opt.min, opt.value, opt.max])].map((n) =>
        opt.unit === 'count' ? String(n) : formatLength(n, unitSystem),
      );
      return ask(
        `What ${opt.label.toLowerCase()} would you like?`,
        `Use the suggested value or enter your own within the shown range.`,
        nums,
      );
    }
    if (step === 4)
      return ask('What would you like to name this project?', 'The name appears on the draft.', [
        useName,
      ]);
    if (step === 5)
      return ask(
        'Are there any project notes to keep?',
        'Describe material or assembly preferences you want to retain with this brief.',
        [noNotes],
      );
    return ask(
      'How should the remaining dimensions be supplied?',
      id === 'panel'
        ? 'Define each shape and its measured dimensions in the custom pieces editor.'
        : 'The measurement form includes the options specific to this construction.',
      [later],
    );
  }
  if (step === 6)
    return ask('Which fabric will you cut?', info.fabric, [
      standard,
      ...(info.category === 'Soft toy'
        ? ['Fleece', 'Minky', 'Felt']
        : info.category === 'Bag' || info.category === 'Organizer'
          ? ['Canvas', 'Denim', 'Cotton twill']
          : ['Cotton', 'Linen', 'Jersey']),
    ]);
  if (step === 7)
    return ask('What color should the preview use?', 'Choose a color that represents the main fabric.', [
      'Natural',
      'Navy',
      'Plum',
      'Teal',
    ]);
  if (step === 8)
    return ask(
      'Which construction detail would you like?',
      recipe?.features.length
        ? 'Choose a detail here. You can combine more in the review form.'
        : 'The review form lists the available construction options.',
      [standard, ...(recipe?.features || [])],
    );
  if (step === 9)
    return ask(
      'What seam allowance do you need?',
      level <= 4
        ? 'This is the distance between the stitching line and the fabric’s cut edge.'
        : 'Enter the cut-line offset from the stitch line.',
      (id === 'glove' ? [3, 4, 5] : [6, 10, 12.7, 15]).map((n) => (n === 12.7 ? '1/2 in' : n + ' mm')),
    );
  if (step === 10)
    return ask(
      'How should this size be labeled?',
      'The label identifies this draft. Its dimensions come from the measurements.',
      ['Custom', 'Sample', 'Prototype'],
    );
  return {
    step: 10,
    isComplete: true,
    question: 'Review your specification',
    rationale: '',
    options: [],
    synthesizedSpec: readSpec(params),
  };
}

export function validateQuizAnswer(params: QuizProps, answer: string): string | undefined {
  const prompt = nextLocalQuizStep(params);
  const choice = prompt.options.some((opt) => opt.label === answer);
  if (!answer.trim()) return 'Enter an answer to continue.';
  if (prompt.step === 1 && !groups[answer] && !designFor(answer))
    return 'Choose a family or name a supported construction.';
  if (prompt.step === 2 && !designFor(answer))
    return 'Choose a listed construction. Select Custom pieces to author your own shapes.';
  if (prompt.step >= 3 && prompt.step <= 5 && !choice) {
    const id = designFor(params.history[1].answer);
    const recipe = getRecipeInfo(id);
    if (
      prompt.question === 'What would you like to name this project?' ||
      prompt.question === 'Are there any project notes to keep?'
    )
      return;
    const design = getCatalogDesign(id);
    const key = (design?.measurements || recipe?.measurements || [])[prompt.step - 3];
    const catalogOption = design?.options[prompt.step - 3 - design.measurements.length];
    if (!key && catalogOption?.unit === '%') {
      if (
        !/^\d+(?:\.\d+)?%?$/.test(answer) ||
        parseFloat(answer) < (catalogOption.min ?? 0) ||
        parseFloat(answer) > (catalogOption.max ?? 500)
      )
        return 'Enter a percentage within the displayed range.';
      return;
    }
    const opt = prompt.step === 5 && !key && !recipe?.dimensions[2] ? recipe?.options[0] : undefined;
    if (!key && !opt && !recipe?.dimensions[prompt.step - 3])
      return 'Use the measurement form for this step.';
    if (key && catalogMeasurement(key).unit === 'degrees') {
      const m = /^\s*(\d+(?:\.\d+)?)\s*(?:°|degrees?)?\s*$/i.exec(answer);
      if (!m || Number(m[1]) > 45) return 'Enter an angle from 0 to 45 degrees.';
    } else if (opt?.unit === 'count') {
      if (!/^\d+$/.test(answer) || Number(answer) < opt.min || Number(answer) > opt.max)
        return `Enter a whole number from ${opt.min} to ${opt.max}.`;
    } else {
      const length = singleLength(answer, params.unitSystem);
      if (
        !length ||
        length <= 0 ||
        length > (opt?.max || (key ? catalogMeasurement(key).max : 5000)) ||
        length < (opt?.min || (key ? catalogMeasurement(key).min : 1))
      )
        return 'Enter a measured length within the field range, for example 300 mm.';
    }
  }
  if (prompt.step === 8 && !choice)
    return 'Choose one of the construction details shown. More controls appear in the review form.';
  if (prompt.step === 9) {
    const sa = singleLength(answer, params.unitSystem);
    if (!sa || sa < 1 || sa > 30) return 'Enter a seam allowance between 1 and 30 mm.';
  }
}

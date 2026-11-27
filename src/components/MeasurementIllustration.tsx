interface Props {
  field: string;
  label: string;
}
const body: Record<string, string> = {
  chest: 'M37 42 Q51 48 65 42',
  hips: 'M35 66 Q50 73 67 66',
  hip: 'M35 66 Q50 73 67 66',
  seat: 'M35 66 Q50 73 67 66',
  seatBack: 'M35 66 Q50 73 67 66',
  waist: 'M39 55 Q51 61 62 55',
  waistBack: 'M39 55 Q51 61 62 55',
  neck: 'M43 27 Q51 31 58 27',
  head: 'M42 16 Q51 20 60 16',
  biceps: 'M63 38 L72 41',
  wrist: 'M74 57 L81 59',
  shoulderToShoulder: 'M35 31 L67 31',
  shoulderToWrist: 'M67 32 L74 45 L80 59',
  shoulderToElbow: 'M67 32 L74 45',
  shoulderSlope: 'M51 31 L68 31 M51 31 L68 36',
  garmentLength: 'M47 29 L47 96',
  hpsToBust: 'M45 29 L45 44',
  hpsToWaistBack: 'M45 29 L45 55',
  waistToArmpit: 'M40 55 L40 40',
  waistToHips: 'M39 55 L38 67',
  crossSeam: 'M40 56 Q36 78 51 79 Q64 78 63 56',
  crossSeamFront: 'M46 55 Q45 74 51 79',
  knee: 'M52 91 Q57 96 62 91',
  waistToFloor: 'M40 55 L40 116',
  waistToKnee: 'M42 55 L42 93',
  waistToSeat: 'M60 55 L60 72',
  waistToUpperLeg: 'M61 55 L61 81',
  heel: 'M55 113 L64 119',
};
const hand: Record<string, string> = {
  hand: 'M29 67 Q47 75 67 66',
  palmLength: 'M49 88 L49 57',
  indexLength: 'M35 55 L35 29',
  middleLength: 'M46 52 L46 19',
  ringLength: 'M57 54 L57 26',
  littleLength: 'M66 58 L66 40',
  thumbLength: 'M29 72 L16 49',
  fingerCirc: 'M40 33 Q46 37 51 32',
};

export function MeasurementIllustration({ field, label }: Props) {
  const bodyPath = body[field],
    handPath = hand[field];
  let base: string, mark: string;
  if (bodyPath) {
    base =
      'M43 12 Q51 5 58 12 Q62 21 54 26 L55 28 L67 31 Q74 40 81 59 L76 62 L63 43 Q58 51 63 58 Q69 69 65 79 L62 95 L65 116 L56 117 L50 81 L46 116 L37 116 L39 95 L36 78 Q32 68 38 57 Q43 50 38 42 L27 62 L21 59 L34 32 L46 28 L47 26 Q39 21 43 12 Z';
    mark = bodyPath;
  } else if (handPath) {
    base =
      'M35 98 L34 84 Q29 80 25 72 L13 49 Q15 43 20 48 L29 59 L29 31 Q33 22 37 30 L39 51 L39 21 Q44 12 49 20 L51 50 L51 27 Q56 17 60 26 L61 54 L62 40 Q66 33 70 41 L72 72 Q70 79 64 85 L61 98 Z';
    mark = handPath;
  } else {
    base = 'M24 47 L66 47 L78 37 L37 37 Z M24 47 L24 86 L66 86 L78 75 L78 37 M66 47 L66 86';
    mark = /depth/i.test(field)
      ? 'M67 95 L83 82'
      : /height|length/i.test(field)
        ? 'M17 47 L17 86'
        : /allowance/i.test(field)
          ? 'M25 73 L32 73 M32 51 L32 82'
          : 'M24 92 L66 92';
  }
  return (
    <svg
      viewBox="0 0 100 126"
      role="img"
      aria-label={label + ' measurement guide'}
      className="measure-drawing"
    >
      <path
        d={base}
        fill="var(--mauve-soft)"
        stroke="var(--mauve-muted)"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d={mark}
        fill="none"
        stroke="var(--mauve-accent-deep)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="4 2"
      />
    </svg>
  );
}

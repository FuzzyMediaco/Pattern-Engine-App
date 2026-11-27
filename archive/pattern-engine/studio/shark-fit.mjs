// Hi 4.10.2 writes the upper fin length under a different key than the lower
// fin reads. Supply the actual walked length and keep solver accuracy in mm
// regardless of toy size. A continuous felt root keeps adjoining teeth intact.
export const sharkFit = {
  name: 'studio.sharkFit',
  version: '1.0.0',
  hooks: {
    postPartDraft({ activePart, activeSet, setStores, parts }) {
      const store = setStores[activeSet];
      // The upstream design passes "material" to an API that reads "from",
      // so all four colours otherwise arrive as a single default fabric row.
      const contrasts = {
        'hi.aboveMouth': 'belly contrast',
        'hi.belly': 'belly contrast',
        'hi.mouth': 'mouth contrast',
        'hi.upperTeeth': 'tooth felt',
        'hi.lowerTeeth': 'tooth felt',
      };
      if (contrasts[activePart]) {
        const key = ['cutlist', activePart, 'materials'];
        const cuts = store.get(key)?.fabric;
        if (cuts) store.set(key, {[contrasts[activePart]]: cuts});
      }
      if (activePart === 'hi.body') store.set('tolerance', 0.08);
      if (activePart === 'hi.topOfFin')
        store.set('topFinCircumference', store.get('topOfFinCircumference'));
      if (activePart === 'hi.lowerTeeth' || activePart === 'hi.upperTeeth') {
        const { paths, Path } = parts[activeSet][activePart].shorthand();
        const original = paths.teeth,
          shifted = original.translate(0, -2);
        paths.teeth = new Path()
          .move(original.start())
          .line(shifted.start())
          .join(shifted)
          .line(original.end());
      }
    },
  },
};

// Stable overview lanes for the historical star map.
// Horizontal position remains chronological; each primary tradition receives
// a stable vertical lane so its members form a recognizable constellation.
(() => {
  "use strict";

  const { traditions, layouts } = window.philosophyAtlasData;
  const titles = new Map(traditions.map(({ id, title }) => [id, title]));
  const orders = Object.fromEntries(layouts.history.tracks.map(({ title, traditionIds }) => [
    title, traditionIds.map(id => titles.get(id)),
  ]));

  const schoolLanes = {};
  for (const names of Object.values(orders)) {
    names.forEach((name, index) => {
      schoolLanes[name] = .045 + .91 * (index + .5) / names.length;
    });
  }

  window.philosophyAtlasLayout = {
    version: 1,
    orders,
    schoolLanes,
    range: [.045, .955],
  };
})();

// A worker that plants: it knows the same ground as the app and fills patches while the picture keeps moving.
import {createGround} from './ground.js';
import {createGrowth} from './growth.js';
import {distances} from './paths.js';
import {sorted} from './lattice.js';
import {indexed} from './trees.js';
import {FLOWERS} from './flowers.js';

let land, growth;
const now = {month: 6};

const TASKS = {
  begin({meta, overview, trees, loose, street, stream}) {
    const near = distances(loose), streets = distances(street);
    land = createGround(meta, overview);
    growth = createGrowth(land, meta.kinds, indexed(trees), {trail: (x, n) => Math.min(near(x, n), streets(x, n)), stream: distances(stream)}, now, FLOWERS);
  },
  tile: ({i, j, tile}) => land.add(i, j, tile),
  patch({id, name, i, j, month}) {
    now.month = month;
    const filled = sorted(growth.patches[name].fill(i, j));
    postMessage({id, filled}, [filled.slot.buffer, filled.look.buffer]);
  }
};
onmessage = ({data}) => TASKS[data.task](data);

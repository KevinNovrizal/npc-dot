import { registerAction, ACTIONS, ACTION_MAP } from './registry';
import { sleep, nap, eatHome, shower, toilet } from './survival';
import { eatOut, coffee, buyGroceries } from './food';
import { work, findJob } from './work';
import { chat } from './social';
import { relax, hangOut, walk, study } from './leisure';
import { findHome } from './housing';
import { wander, goHome, idle } from './idle';

registerAction(sleep, nap, eatHome, shower, toilet, eatOut, coffee, buyGroceries, work, findJob, chat, relax, hangOut, walk, study, findHome, wander, goHome, idle);

export { ACTIONS, ACTION_MAP };

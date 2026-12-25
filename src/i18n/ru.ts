// Русский словарь — исходный: остальные языки объявляются с его типом (docs/02-architecture.md §9).
import { about } from './sections/about';
import { briefing } from './sections/briefing';
import { campaign } from './sections/campaign';
import { challenges } from './sections/challenges';
import { scenarios } from './sections/scenarios';
import { choices } from './sections/choices';
import { review } from './sections/review';
import { daily } from './sections/daily';
import { single } from './sections/single';
import { common } from './sections/common';
import { encyclopedia } from './sections/encyclopedia';
import { menu } from './sections/menu';
import { names } from './sections/names';
import { profile } from './sections/profile';
import { report } from './sections/report';
import { sandbox } from './sections/sandbox';
import { settings } from './sections/settings';
import { shift } from './sections/shift';
import { spikes } from './sections/spikes';
import { study } from './sections/study';
import { transfer } from './sections/transfer';

export const ru = { common, menu, settings, about, briefing, encyclopedia, spikes, shift, names, profile, report, review, choices, sandbox, campaign, daily, single, challenges, scenarios, transfer, study };

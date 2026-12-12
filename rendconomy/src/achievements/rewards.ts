// More achievement rewards (An Update Sized Update, December 2026): titles you earn (finish a category, or reach a
// number of achievements) and set for free from your inventory, a Mystery box every 10 achievements, and the
// Holographic paint at 50.
import type { Db } from '../core/db';
import { CATEGORIES, type Category } from './list';

/** The title for finishing every achievement in a category. */
export const CATEGORY_TITLES: Partial<Record<Category, string>> = {
  start: 'All Settled In', market: 'Wolf of Main Street', jobs: 'Workaholic', casino: 'High Roller', social: 'Social Butterfly',
  companies: 'Tycoon', heists: 'Mastermind', fishing: 'Master Angler', farming: 'Green Thumb', property: 'Landlord',
  underground: 'Nobody Saw Anything', city: 'Pillar of the Community', shop: 'Marquez\'s Regular', site: 'Extremely Online',
  holiday: 'Holiday Spirit', birthday: 'Party Animal', museum: 'Curator', backstage: 'Backstage Pass'
};
/** The titles for reaching a number of achievements. */
export const COUNT_TITLES: [number, string][] = [[25, 'Achiever'], [50, 'Overachiever'], [100, 'Completionist']];
export const REWARDS = { boxEvery: 10, paintAt: 50, paint: 'holo', backstagePaint: 'static' };

/** Every title someone has earned, and how. */
export function earnedTitles(db: Db, userId: string): { title: string; why: string }[] {
  const have = new Set(db.all<{ id: string }>('SELECT id FROM achievements WHERE user_id = ?', userId).map((r) => r.id));
  const out: { title: string; why: string }[] = [];
  for (const [cat, title] of Object.entries(CATEGORY_TITLES) as [Category, string][]) if (have.has(`complete_${cat}`)) out.push({ title, why: `Every ${CATEGORIES[cat].label} achievement` });
  for (const [n, title] of COUNT_TITLES) if (have.size >= n) out.push({ title, why: `${n} achievements` });
  return out;
}

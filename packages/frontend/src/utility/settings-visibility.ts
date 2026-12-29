/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { SearchIndexItem } from '@/utility/inapp-search.js';
import { filterSearchIndexes } from '@/utility/inapp-search.js';

export function visibleSettings(items: SearchIndexItem[], developer: boolean, compact: boolean, emailEnabled = true, policies?: { watermarkAvailable: boolean; chatAvailability: string }, rules?: { hardWords: boolean; temporary: boolean; developerTools?: boolean }): SearchIndexItem[] {
	return filterSearchIndexes(items, item =>
		(rules?.hardWords !== false || !item.keywords.includes('active-hard-mute')) &&
		(rules?.temporary !== false || !item.keywords.includes('active-temporary-hide')) &&
		(policies?.watermarkAvailable !== false || !item.keywords.includes('watermark')) &&
		(policies?.chatAvailability !== 'unavailable' || !item.keywords.includes('messaging')) &&
		(emailEnabled || item.path !== '/settings/email') &&
		(developer || rules?.developerTools || !item.keywords.includes('developer-tools')) &&
		(developer || !item.keywords.includes('technical-only')) &&
		(!compact || !item.keywords.includes('classic-sidebar')));
}

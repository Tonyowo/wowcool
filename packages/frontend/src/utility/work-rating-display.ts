/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export const minimumRatings = 3;
export const verdictMinimum = 10;

export function ratingCaption(count: number, average: number, labels: {
	ratingFew: string; ratingInsufficient: string; ratingLabels: string; noScore: string;
}) {
	if (!count) return labels.noScore;
	if (count < minimumRatings) return labels.ratingInsufficient;
	if (count < verdictMinimum) return labels.ratingFew;
	const index = [3, 4, 5, 6, 7, 8, 9, 9.5].filter(threshold => average >= threshold).length;
	return labels.ratingLabels.split('|')[index];
}

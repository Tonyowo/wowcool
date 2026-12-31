/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Only these original brand assets have local copies. Never rewrite a custom
// image, an attachment URL with parameters, or an administrator's new upload.
export const originalCover = 'https://cdn.wowcool.moe/389f42fc-078c-467a-8ee5-8a13a4dc26fd.jpg';

export function communityIcon(url: string | null | undefined): string {
	return !url || url === 'https://cdn.wowcool.moe/17ef5b5a-3e39-4dd5-a195-8371876ac176.png' ? '/vite/wowcool.png' : url;
}

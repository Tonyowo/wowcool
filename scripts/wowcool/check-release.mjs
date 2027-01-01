/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import './check-community-languages.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';
import { wowcoolVersion } from './version.mjs';

const read = file => readFileSync(file, 'utf8');
const prerelease = wowcoolVersion.includes('-');
for (const path of ['components/MkVisitorDashboard', 'pages/about.overview', 'pages/contact']) {
	const source = read('packages/frontend/src/' + path + '.vue');
	assert(source.includes("wowcoolVersion.includes('-')"), path + ' missing release stage check');
}
if (!prerelease) {
	const docs = JSON.parse(read('packages/frontend/src/utility/community-documents.json'));
	for (const [lang, doc] of Object.entries(docs)) {
		assert.doesNotMatch(doc.terms.flat().join(' '), /公测|公測|\bbeta\b|テスト中/i, lang + ' outdated beta terms');
	}
}
const timeline = read('packages/frontend/src/pages/timeline.vue');
const tabs = timeline.split('const communityTabs = computed(() => {')[1].split('\n});')[0];
assert.deepEqual([...tabs.matchAll(/key: '([^']+)'/g)].map(m => m[1]), ['local', 'home']);
assert.equal(tabs.match(/tabs\.push/g)?.length, 2);
assert(timeline.includes('if (communityHome.value) return defaultFeed.value;'));
assert(timeline.includes("prefer.r.homeDefaultFeed.value === 'home' || !isAvailableBasicTimeline('local') ? 'home' : 'local'"));
assert(tabs.includes("prefer.r.homeFirstFeed.value === 'home' ? tabs.reverse() : tabs"));
const preferences = read('packages/frontend/src/preferences/def.ts');
for (const key of ['homeDefaultFeed', 'homeFirstFeed']) {
	assert(preferences.includes(key + ": {\n\t\tdefault: 'local'"));
}
assert(timeline.includes('if (communityHome.value) return sidebarSearch.value ? [] : [search];'));
assert(!timeline.includes('ti-adjustments-horizontal'));
assert(!read('packages/frontend/src/ui/_common_/navbar.vue').includes('communitySidebarSearch'));
const row = read('packages/frontend/src/pages/user/relation-row.vue');
for (const part of ['@{{ user.username }}', 'v-if="user.host"><wbr/>@{{ user.host }}', 'userPage(user)', 'overflow-wrap: anywhere']) assert(row.includes(part), part);

assert(!read('packages/frontend/src/router.definition.ts').includes("import('@/pages/kuping-awards.vue')"));
for (const page of ['kuping', 'kuping-sidebar', 'kuping-ranking']) {
	assert(!read('packages/frontend/src/pages/' + page + '.vue').includes('/works/awards'), page);
}

const vite = 'built/_frontend_vite_';
const manifest = JSON.parse(read(vite + '/manifest.json'));
const about = basename(manifest['src/pages/about.overview.vue'].file);
const chunks = [...new Set(Object.values(manifest).map(m => m.file).filter(f => /^scripts\/.*\.js$/.test(f)))];
assert(chunks.length > 0);
const labels = { 'zh-CN': ['广场', '关注'], 'zh-TW': ['廣場', '追蹤'], 'en-US': ['Local', 'Following'], 'ja-JP': ['ローカル', 'フォロー中'] };
for (const [lang, [local, home]] of Object.entries(labels)) {
	const overview = read(vite + '/' + lang + '/' + about);
	assert(['"', "'", '`'].some(quote => overview.includes(quote + wowcoolVersion + quote)), lang + ' stale wowcool version in About');
	const js = chunks.map(name => read(vite + '/' + lang + '/' + basename(name))).join('\n');
	const marker = 'key:`local`,title:"' + local + '"';
	const pos = js.indexOf(marker);
	assert(pos > 0, lang);
	const group = js.slice(js.lastIndexOf('=[]', pos), pos + 260).match(/^=\[\].*?\.homeFirstFeed\.value===`home`\?[\w$]+\.reverse\(\):[\w$]+\}\),/)?.[0] ?? '';
	assert(group.length > 0 && group.length < 260 && group.includes('key:`home`,title:"' + home + '"'), lang);
	assert.deepEqual([...group.matchAll(/key:`([^`]+)`/g)].map(m => m[1]), ['local', 'home']);
	if (lang === 'zh-CN') {
		for (const label of ['新用户注册', '社区新帖']) assert(js.includes(label), label);
		if (prerelease) assert(js.includes('公开测试中，功能未完善'));
	}
}
const backend = 'packages/backend/built/';
assert(readdirSync(backend).some(f => f.endsWith('.js') && read(backend + f).includes('WOWCOOL_LIMITED_FEDERATION')));
if (process.argv[2] === '--production') {
	assert.match(process.argv[3] ?? '', /^[a-f0-9]{40}$/);
	assert.equal(read('RELEASE_SHA').trim(), process.argv[3]);
	assert(existsSync('.config/wowcool-limited-federation'));
}
console.log('wowcool ' + wowcoolVersion + ' release checks passed');

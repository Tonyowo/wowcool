/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { createVisibilityAwareInterval } from '@@/js/interval.js';
import type { StorageProvider } from '@/preferences/manager.js';
import { cloudBackup } from '@/preferences/utility.js';
import { miLocalStorage } from '@/local-storage.js';
import { isSameScope, PreferencesManager } from '@/preferences/manager.js';
import { store } from '@/store.js';
import { $i } from '@/i.js';
import { TypedBroadcastChannel as BroadcastChannel } from '@/utility/typed-broadcast-channel.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { onAppResume } from '@/utility/app-resume.js';
import { matchesSession } from '@/utility/account-session.js';
import { TAB_ID } from '@/tab-id.js';

// クラウド同期用グループ名
const syncGroup = 'default';

let loadedSnapshot: string | null = null;
const io: StorageProvider = {
	load: () => {
		const savedProfileRaw = miLocalStorage.getItem('preferences');
		loadedSnapshot = savedProfileRaw;
		if (savedProfileRaw == null) {
			return null;
		} else {
			return JSON.parse(savedProfileRaw);
		}
	},

	save: (ctx) => {
		const snapshot = JSON.stringify(ctx.profile);
		miLocalStorage.setItem('preferences', snapshot);
		loadedSnapshot = snapshot;
	},

	cloudGet: async (ctx) => {
		// TODO: この取得方法だとアカウントが変わると保存場所も変わってしまうので改修する
		// 例えば複数アカウントある場合でも設定値を保存するための「プライマリアカウント」を設定できるようにするとか
		try {
			const cloudData = await misskeyApi('i/registry/get', {
				scope: ['client', 'preferences', 'sync'],
				key: syncGroup + ':' + ctx.key,
			}, undefined, AbortSignal.timeout(15000)) as [any, any][];
			const target = cloudData.find(([scope]) => isSameScope(scope, ctx.scope));
			if (target == null) return null;
			return {
				value: target[1],
			};
		} catch (err: any) {
			if (err.code === 'NO_SUCH_KEY') { // TODO: いちいちエラーキャッチするのは面倒なのでキーが無くてもエラーにならない maybe-get のようなエンドポイントをバックエンドに実装する
				return null;
			} else {
				throw err;
			}
		}
	},

	cloudSet: async (ctx) => {
		let cloudData: [any, any][] = [];
		try {
			cloudData = await misskeyApi('i/registry/get', {
				scope: ['client', 'preferences', 'sync'],
				key: syncGroup + ':' + ctx.key,
			}, undefined, AbortSignal.timeout(15000)) as [any, any][];
		} catch (err: any) {
			if (err.code === 'NO_SUCH_KEY') { // TODO: いちいちエラーキャッチするのは面倒なのでキーが無くてもエラーにならない maybe-get のようなエンドポイントをバックエンドに実装する
				cloudData = [];
			} else {
				throw err;
			}
		}

		const i = cloudData.findIndex(([scope]) => isSameScope(scope, ctx.scope));

		if (i === -1) {
			cloudData.push([ctx.scope, ctx.value]);
		} else {
			cloudData[i] = [ctx.scope, ctx.value];
		}

		await misskeyApi('i/registry/set', {
			scope: ['client', 'preferences', 'sync'],
			key: syncGroup + ':' + ctx.key,
			value: cloudData,
		}, undefined, AbortSignal.timeout(15000));
	},

	cloudGetBulk: async (ctx) => {
		const entries = await misskeyApi<Record<string, unknown>>('i/registry/get-all', {
			scope: ['client', 'preferences', 'sync'],
		}, undefined, AbortSignal.timeout(15000));
		const res: Partial<Record<string, any>> = {};
		for (const { key, scope } of ctx.needs) {
			const rows = entries[syncGroup + ':' + key];
			if (!Array.isArray(rows)) continue;
			const row = rows.find(item => Array.isArray(item) && item.length === 2 &&
				item[0] != null && typeof item[0] === 'object' && !Array.isArray(item[0]) && isSameScope(item[0], scope));
			if (row) res[key] = row[1];
		}

		return res;
	},
};

export const prefer = new PreferencesManager(io, $i);

onAppResume(() => {
	reconcilePreferences();
	if ($i && matchesSession($i, () => miLocalStorage.getItemAsJson('account'))) {
		void prefer.refreshSyncedPreferences();
	}
});

//#region タブ間同期
// A BroadcastChannel message may arrive before localStorage in another process.
// Keep compatibility with older tabs and reconcile once per stored snapshot.
function reconcilePreferences() {
	if (miLocalStorage.getItem('preferences') !== loadedSnapshot) prefer.reloadProfile();
}

window.addEventListener('storage', event => {
	if (event.key === 'preferences' && event.storageArea === window.localStorage) reconcilePreferences();
});

const preferencesChannel = new BroadcastChannel<{
	type: 'preferencesUpdate';
	tabId: string;
	timestamp: number;
}>('preferences');

function broadcastPreferences() {
	preferencesChannel.postMessage({
		type: 'preferencesUpdate',
		tabId: TAB_ID,
		timestamp: Date.now(),
	});
}

prefer.on('committed', broadcastPreferences);
prefer.on('optionsChanged', broadcastPreferences);

preferencesChannel.addEventListener('message', (ev) => {
	const msg = ev.data;
	if (msg.type === 'preferencesUpdate' && msg.tabId !== TAB_ID) reconcilePreferences();
});
//#endregion

//#region 定期クラウドバックアップ
let latestBackupAt = 0;

// documentが非表示の間は実行されない (同期されていない古い値がバックアップされるのを防ぐ意味もある)
createVisibilityAwareInterval(() => {
	if ($i == null) return;
	if (!store.s.enablePreferencesAutoCloudBackup) return;
	if (prefer.profile.modifiedAt <= latestBackupAt) return;

	const modifiedAt = prefer.profile.modifiedAt;
	cloudBackup().then(saved => {
		if (saved) latestBackupAt = modifiedAt;
	}).catch(() => {
		// Offline or busy. Leave the revision pending for the next visible tick.
	});
}, 1000 * 60 * 3);
//#endregion

if (_DEV_) {
	(window as any).prefer = prefer;
	(window as any).cloudBackup = cloudBackup;
}

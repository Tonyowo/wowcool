/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { compareStringIncludes } from '@/utility/intl-string.js';

// Only match destinations from the user's already filtered menu or search index.
const aliases: Record<string, string[]> = {
	'/settings/profile': ['头像', '頭像', '昵称', '暱稱', '个性签名', '个人简介', '背景图'],
	'/settings/security': ['密码', '密碼', '登录验证', '登录记录', '登录设备', '两步验证', '二步验证', '双重验证'],
	'/settings/privacy': ['关注申请', '私信', '好友', '可见范围'],
	'/settings/mute-block': ['拉黑', '黑名单', '黑名單', '屏蔽词', '屏蔽用户'],
	'/settings/preferences': ['语言', '語言', '字号', '字體', '字体', '省流量', '自动播放'],
	'/settings/theme': ['换肤', '皮肤', '夜间模式', '深色模式', '暗黑模式', '浅色模式'],
	'/settings/drive': ['云盘', '雲端硬碟', '文件', '空间', '上传', '图片', '视频'],
	'/settings/navbar': ['侧边栏', '侧栏', '手势', '下拉刷新', '底部导航'],
	'/settings/account-data': ['数据导出', '导入数据', '下載資料', '备份帖子'],
	'/settings/other': ['注销账号', '删除账号', '缓存', '高级设置'],
	'/settings/sounds': ['铃声', '声音', '音量'],
	'/admin/users': ['账号管理', '封禁', '禁言', '用户查询'],
	'/admin/verification': ['字幕组', '字幕发布', '官方认证', '个人认证', '组织认证'],
	'/admin/team': ['管理员', '站务', '版主', '权限'],
	'/admin/settings': ['站点名称', '网站名称', '站点介绍'],
	'/admin/email-settings': ['邮件', '邮箱', 'SMTP'],
	'/admin/security': ['验证码', '人机验证', '防机器人', 'captcha', 'Turnstile'],
	'/admin/system-webhook': ['webhook'],
	'/admin/job-queue': ['作业队列', '任務佇列', '任务队列', '排队', '定时发帖', 'queue'],
	'/admin/modlog': ['操作记录', '管理记录'],
	'/admin/community-pulse': ['用户活跃', '回访', '留存', '曝光', '运营评估'],
	'/admin/overview': ['用户总数', '帖子总数', '总用户数', '总帖子数', '统计'],
};

export function matchesMenuLabel(path: string | undefined, label: string, value: string) {
	return compareStringIncludes(label, value) || (!!path && !!aliases[path]?.some(alias => compareStringIncludes(alias, value)));
}

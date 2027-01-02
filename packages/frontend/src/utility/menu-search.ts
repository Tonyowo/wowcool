/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { compareStringIncludes } from '@/utility/intl-string.js';

// Only match destinations from the user's already filtered menu or search index.
const aliases: Record<string, string[]> = {
	'/settings/profile': ['头像', '頭像', '昵称', '暱稱', '个性签名', '个人简介', '背景图'],
	'/settings/security': ['密码', '密碼', '登录验证', '登录记录', '登录设备', '通行密钥', '登录历史', '异地登录', '两步验证', '二步验证', '双重验证'],
	'/settings/privacy': ['关注申请', '关注审批', '谁能看我的关注', '谁能看我的粉丝', '隐藏关注', '隐藏粉丝', '隐藏在线状态', '私聊权限', '私信', '好友', '可见范围'],
	'/settings/mute-block': ['拉黑', '黑名单', '黑名單', '屏蔽词', '屏蔽用户'],
	'/settings/mute-block#muted': ['取消屏蔽', '屏蔽用户', '解除屏蔽'],
	'/settings/mute-block#blocked': ['取消拉黑', '移出黑名单', '解除拉黑', '黑名單'],
	'/settings/security#twofa': ['双重验证', '二步验证', '登录验证'],
	'/settings/preferences': ['语言', '語言', '字号', '字體', '字体', '省流量', '自动播放', '发送键'],
	'/settings/theme': ['换肤', '皮肤', '夜间模式', '深色模式', '暗黑模式', '浅色模式'],
	'/settings/drive': ['云盘', '雲端硬碟', '文件', '空间', '上传', '图片', '视频'],
	'/settings/navbar': ['首页', '首页默认', '默认打开', '标签顺序', '广场', '关注页', '首頁', '標籤順序', '廣場', '侧边栏', '侧栏', '手势', '下拉刷新', '底部导航'],
	'/settings/account-data': ['数据导出', '导入数据', '下載資料', '备份帖子', '导出黑名单', '导出关注列表', '导出收藏'],
	'/settings/notifications': ['关闭通知', '消息通知', '关闭提醒', '点赞', '评论', '回复', '转发', '提醒', '推送', '消息合并'],
	'/settings/accounts': ['添加账号', '多账号', '换号', '切换账号', '注销账号', '删除账号', '切換帳號', '登出'],
	'/settings/profiles': ['恢复设置', '云备份', '还原设置', '设置备份', '备份设置'],
	'/settings/email': ['换绑邮箱', '更换邮箱'],
	'/settings/other': ['清除缓存', '缓存', '高级设置'],
	'/settings/sounds': ['铃声', '声音', '音量'],
	'/admin/abuses': ['处罚', '举报记录', '违规', '檢舉'],
	'/admin/appeals': ['申诉处理', '申请解封', '处罚申诉', '解封', '申訴'],
	'/admin/chat-rooms': ['兴趣群', '群管理', '管理群聊', '管理兴趣群', '群组', '群組'],
	'/admin/interests': ['兴趣分类', '興趣分類', '自动收录', '自动同步', '历史补录', '收录进度', '自動同步'],
	'/admin/work-links': ['作品库', '作品庫', '作品关联', '作品审核', '作品下架'],
	'/admin/work-scores': ['评分审核', '异常评分', '評分'],
	'/admin/moderation': ['注册设置', '开放注册', '注册邮箱', '開放註冊'],
	'/admin/users': ['账号管理', '封禁', '禁言'],
	adminLookup: ['查账号', '查询账号', '查找', '查用户', '查文件', '查找用户', '查找文件', '用户查询', '文件查询', '查詢', '查找使用者'],
	'/admin/verification': ['加V', '字幕管理', '管理字幕组', '字幕组认证', '字幕创作者认证', '字幕权限', '字幕发布权限', '字幕發佈權限', '字幕组', '字幕发布', '官方认证', '个人认证', '组织认证'],
	'/admin/team': ['管理员', '站务', '版主', '权限'],
	'/admin/settings': ['站点配置', '系统配置', '服务器名称', '服务器简介', '联络地址', '站点名称', '网站名称', '站点介绍'],
	'/admin/email-settings': ['邮件', '邮箱', 'SMTP'],
	'/admin/security': ['验证码', '人机验证', '防机器人', 'captcha', 'Turnstile'],
	'/admin/system-webhook': ['webhook'],
	'/admin/job-queue': ['作业队列', '任務佇列', '任务队列', '排队', '定时发帖', 'queue'],
	'/admin/modlog': ['操作记录', '管理记录'],
	'/admin/community-pulse': ['数据统计', '用户统计', '每日新增', '新增用户', '活跃用户', '每日注册', '用户活跃', '回访', '留存', '曝光', '运营评估'],
	'/admin/overview': ['用户总数', '帖子总数', '总用户数', '总帖子数', '统计'],
};

// These terms refer to an existing task, not every field containing the word.
// Match only against entries already available to this viewer.
const taskTargets: Record<string, readonly string[]> = {
	换密码: ['/settings/security#password'],
	更改密码: ['/settings/security#password'],
	改昵称: ['/settings/profile#nickname'],
	修改昵称: ['/settings/profile#nickname'],
	谁能私聊我: ['/settings/privacy#chatScope'],
	谁可以私信我: ['/settings/privacy#chatScope'],
	关闭自动播放: ['/settings/preferences#autoplay'],
	设置首页: ['/settings/navbar'],
	清缓存: ['/settings/other#clearCache'],
	不看他的动态: ['/settings/mute-block#muted'],
	注销: ['/settings/accounts#closeAccount'],
	删除账号: ['/settings/accounts#closeAccount'],
	封号: ['/admin/users'],
	查举报: ['/admin/abuses'],
	任命站务: ['/admin/team'],
	发公告: ['/admin/announcements'],
	活跃人数: ['/admin/community-pulse'],
	用户: ['/admin/users', 'adminLookup'],
	账号: ['/settings/accounts', '/settings/security', '/my/discipline', '/admin/users', '/admin/verification'],
	管理员: ['/admin/team'],
	统计: ['/admin/overview', '/admin/community-pulse'],
	配置: ['/admin/settings'],
	双重验证: ['/settings/security#twofa'],
	二步验证: ['/settings/security#twofa'],
	拉黑: ['/settings/mute-block#blocked'],
	黑名單: ['/settings/mute-block#blocked'],
	提醒: ['/settings/notifications'],
	屏蔽用户: ['/settings/mute-block#muted'],
	备份: ['/settings/profiles'],
	黑名单: ['/settings/mute-block#blocked'],
	已屏蔽的用户: ['/settings/mute-block#muted'],
};

export function menuTaskTargets(value: string): readonly string[] {
	return Object.hasOwn(taskTargets, value) ? taskTargets[value] : [];
}

export function matchesMenuAlias(path: string, value: string) {
	return Object.hasOwn(aliases, path) && aliases[path].some(alias => compareStringIncludes(alias, value));
}

export function matchesMenuLabel(path: string | undefined, label: string, value: string) {
	return compareStringIncludes(label, value) || (!!path && matchesMenuAlias(path, value));
}

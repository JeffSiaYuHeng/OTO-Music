"use client";

import React, { createContext, useCallback, useContext, useEffect, useState, useMemo } from "react";

export type Language = "en" | "zh";

export interface I18nContextType {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const STORAGE_KEY = "oto.language";

const DICTIONARY: Record<Language, Record<string, string>> = {
  en: {
    // Nav & Shell
    "nav.home": "Home",
    "nav.search": "Search",
    "nav.library": "Library",
    "nav.playlists": "Playlists",
    "nav.favorites": "Favourite Songs",
    "nav.recent": "Recently Added",
    "nav.artists": "Artists",
    "nav.albums": "Albums",
    "nav.songs": "Songs",
    "nav.tools": "Tools",
    "nav.addMusic": "Add Music",
    "nav.settings": "Settings",
    "nav.account": "Account & Settings",
    "nav.newPlaylist": "New Playlist",
    "nav.playlistName": "Playlist name…",
    "nav.create": "Create",
    "nav.addDownloaded": "Add & Downloaded",

    // Home
    "home.goodMorning": "Good morning",
    "home.goodAfternoon": "Good afternoon",
    "home.goodEvening": "Good evening",
    "home.station": "Your Station",
    "home.madeForYou": "Made for You",
    "home.heavyRotation": "Heavy Rotation",
    "home.mostPlayed": "Your most played artists",
    "home.recentlyAdded": "Recently Added",
    "home.albumsForYou": "Albums For You",
    "home.seeAll": "See all",
    "home.playAll": "Play All",
    "home.shuffle": "Shuffle",
    "home.songsCount": "{count} songs",
    "home.albumsCount": "{count} albums",
    "home.artistsCount": "{count} artists",

    // Library & Track list
    "track.playAll": "Play",
    "track.shuffle": "Shuffle",
    "track.sort": "Sort",
    "track.sortTitle": "Title",
    "track.sortArtist": "Artist",
    "track.sortAlbum": "Album",
    "track.sortYear": "Year",
    "track.sortRecent": "Recently Added",
    "track.playNext": "Play Next",
    "track.addToQueue": "Add to Queue",
    "track.addToPlaylist": "Add to Playlist",
    "track.removeFromPlaylist": "Remove from Playlist",
    "track.renamePlaylist": "Rename Playlist",
    "track.deletePlaylist": "Delete Playlist",
    "track.deleteSong": "Delete Song",
    "track.favorite": "Favorite",
    "track.unfavorite": "Favorited",
    "track.edit": "Edit Details",
    "track.empty": "No songs yet",
    "track.songsTotal": "{count} songs",
    "track.songTotal": "1 song",

    // Search
    "search.placeholder": "Artists, Songs, Lyrics, and more",
    "search.scopeLibrary": "Your Library",
    "search.scopeOnline": "OTO Music",
    "search.recent": "Recent Searches",
    "search.clear": "Clear",
    "search.topResult": "Top Result",
    "search.noResults": "No results for “{query}”",
    "search.inLibrary": "In Library",
    "search.previewing": "Previewing",
    "search.prompt": "Search OTO Music to preview and download tracks.",
    "search.moreActions": "More actions",

    // Download & Add
    "dl.title": "Add Music",
    "dl.subtitle": "Search with 30s preview, paste a URL, or track download status.",
    "dl.tabSearch": "Search & Preview",
    "dl.tabUrl": "Link / Batch",
    "dl.tabStatus": "Download Status",
    "dl.searchPlaceholder": "Search artist or song title…",
    "dl.searchBtn": "Search",
    "dl.searching": "Searching…",
    "dl.downloadBtn": "Download",
    "dl.inProgress": "{count} downloads in progress",
    "dl.inProgressSingle": "1 download in progress",
    "dl.viewStatus": "View Status →",
    "dl.alreadyInLibrary": "Already in your library",
    "dl.batchHint": "Enter to queue · duplicate check runs automatically",
    "dl.batchPlaceholder": "YouTube link, Spotify link, or “Artist - Title”…",
    "dl.statusAll": "All",
    "dl.statusActive": "Active",
    "dl.statusDone": "Done",
    "dl.statusFailed": "Failed",
    "dl.clearFinished": "Clear finished",
    "dl.cancel": "Cancel",
    "dl.statusQueued": "Queued",
    "dl.statusPreparing": "Preparing",
    "dl.statusDownloading": "Downloading",
    "dl.statusTagging": "Tagging",
    "dl.statusSuccess": "Done",
    "dl.statusError": "Failed",
    "dl.statusCancelled": "Cancelled",

    // Player
    "player.nowPlaying": "Now Playing",
    "player.upNext": "Up Next",
    "player.lyrics": "Lyrics",
    "player.noLyrics": "No lyrics available",
    "player.sleepTimer": "Sleep Timer",
    "player.timerOff": "Off",
    "player.timerTrack": "End of track",
    "player.min15": "15 minutes",
    "player.min30": "30 minutes",
    "player.min45": "45 minutes",
    "player.hour1": "1 hour",
    "player.devices": "Playback Output",
    "player.thisDevice": "This Device",
    "player.transferTo": "Transfer to {device}",
    "player.repeatOff": "Repeat: Off",
    "player.repeatAll": "Repeat: All",
    "player.repeatOne": "Repeat: One",

    // Settings / Account
    "settings.title": "Settings",
    "settings.preferences": "Preferences",
    "settings.language": "Interface Language",
    "settings.languageDesc": "Choose your preferred display language for the application.",
    "settings.langEn": "English",
    "settings.langZh": "简体中文 (Chinese)",
    "settings.account": "Account",
    "settings.loginAndPassword": "My Login & Password",
    "settings.displayName": "Display name",
    "settings.username": "Username",
    "settings.currentPassword": "Current password",
    "settings.newPassword": "New password",
    "settings.saveAccount": "Save my account",
    "settings.thisDevice": "This device",
    "settings.deviceName": "Device name",
    "settings.save": "Save",
    "settings.playbackOutput": "Playback output",
    "settings.noOtherDevices": "No other devices are connected.",
    "settings.signedInBrowsers": "Signed-in browsers",
    "settings.sessionsDesc": "Each browser holds a long-lived session for your account. Revoking one signs it out.",
    "settings.signOut": "Sign out of this device",
    "settings.adminUserMgmt": "Admin · User Management",
    "settings.adminDesc": "Send a one-time invite URL so someone can set their own password and get a private library where they can download songs.",
    "settings.inviteLink": "Invite new user (self-set password link)",
    "settings.createDirect": "Create account with password",
    "settings.pendingInvites": "Pending Invites",
    "settings.accounts": "Accounts",
    "settings.copyUrl": "Copy URL",
    "settings.copied": "Copied!",
    "settings.revoke": "Revoke",
    "settings.resetLink": "Reset Link",
    "settings.signOutAll": "Sign Out All",
    "settings.remove": "Remove",

    // Modals & General
    "common.cancel": "Cancel",
    "common.confirm": "Confirm",
    "common.delete": "Delete",
    "common.save": "Save",
    "common.back": "Back",
    "common.edit": "Edit",
    "modal.deleteSongTitle": "Delete song",
    "modal.deleteSongMsg": "Delete “{title}” from the library? This cannot be undone.",
    "modal.deletePlaylistTitle": "Delete playlist",
    "modal.deletePlaylistMsg": "Delete playlist “{title}”? Your songs will remain in the library.",
    "modal.editSongTitle": "Edit song metadata",
  },
  zh: {
    // Nav & Shell
    "nav.home": "首页",
    "nav.search": "搜索",
    "nav.library": "资料库",
    "nav.playlists": "歌单",
    "nav.favorites": "最爱歌曲",
    "nav.recent": "最近添加",
    "nav.artists": "艺人",
    "nav.albums": "专辑",
    "nav.songs": "歌曲",
    "nav.tools": "工具",
    "nav.addMusic": "添加音乐",
    "nav.settings": "设置",
    "nav.account": "设置与账户",
    "nav.newPlaylist": "新建歌单",
    "nav.playlistName": "歌单名称…",
    "nav.create": "创建",
    "nav.addDownloaded": "添加与下载",

    // Home
    "home.goodMorning": "早上好",
    "home.goodAfternoon": "下午好",
    "home.goodEvening": "晚上好",
    "home.station": "专属电台",
    "home.madeForYou": "为你推荐",
    "home.heavyRotation": "常听精选",
    "home.mostPlayed": "你经常收听的艺人",
    "home.recentlyAdded": "最近添加",
    "home.albumsForYou": "推荐专辑",
    "home.seeAll": "查看全部",
    "home.playAll": "全部播放",
    "home.shuffle": "随机播放",
    "home.songsCount": "{count} 首歌曲",
    "home.albumsCount": "{count} 张专辑",
    "home.artistsCount": "{count} 位艺人",

    // Library & Track list
    "track.playAll": "播放",
    "track.shuffle": "随机播放",
    "track.sort": "排序",
    "track.sortTitle": "歌曲名",
    "track.sortArtist": "艺人",
    "track.sortAlbum": "专辑",
    "track.sortYear": "发行年份",
    "track.sortRecent": "最近添加",
    "track.playNext": "下一首播放",
    "track.addToQueue": "加入播放队列",
    "track.addToPlaylist": "添加到歌单",
    "track.removeFromPlaylist": "从歌单中移除",
    "track.renamePlaylist": "重命名歌单",
    "track.deletePlaylist": "删除歌单",
    "track.deleteSong": "删除歌曲",
    "track.favorite": "收藏",
    "track.unfavorite": "已收藏",
    "track.edit": "编辑信息",
    "track.empty": "暂无歌曲",
    "track.songsTotal": "{count} 首歌曲",
    "track.songTotal": "1 首歌曲",

    // Search
    "search.placeholder": "搜索艺人、歌曲、专辑…",
    "search.scopeLibrary": "资料库",
    "search.scopeOnline": "在线音乐",
    "search.recent": "最近搜索",
    "search.clear": "清除",
    "search.topResult": "最佳匹配",
    "search.noResults": "未找到与“{query}”相关的内容",
    "search.inLibrary": "已在资料库",
    "search.previewing": "试听中",
    "search.prompt": "在在线音乐库中搜索歌曲，可直接试听或一键下载到本地资料库。",
    "search.moreActions": "更多操作",

    // Download & Add
    "dl.title": "添加音乐",
    "dl.subtitle": "在线试听 30 秒片段、粘贴链接或查看下载进度。",
    "dl.tabSearch": "搜索试听",
    "dl.tabUrl": "链接 / 批量",
    "dl.tabStatus": "下载进度",
    "dl.searchPlaceholder": "输入艺人或歌曲名称…",
    "dl.searchBtn": "搜索",
    "dl.searching": "搜索中…",
    "dl.downloadBtn": "下载",
    "dl.inProgress": "{count} 个下载任务进行中",
    "dl.inProgressSingle": "1 个下载任务进行中",
    "dl.viewStatus": "查看状态 →",
    "dl.alreadyInLibrary": "已在您的资料库中",
    "dl.batchHint": "按回车即可加入下载 · 自动进行重复检测",
    "dl.batchPlaceholder": "YouTube 链接、Spotify 链接或“歌手 - 歌名”…",
    "dl.statusAll": "全部",
    "dl.statusActive": "进行中",
    "dl.statusDone": "已完成",
    "dl.statusFailed": "失败",
    "dl.clearFinished": "清理已完成",
    "dl.cancel": "取消",
    "dl.statusQueued": "排队中",
    "dl.statusPreparing": "准备中",
    "dl.statusDownloading": "下载中",
    "dl.statusTagging": "写入标签",
    "dl.statusSuccess": "已完成",
    "dl.statusError": "失败",
    "dl.statusCancelled": "已取消",

    // Player
    "player.nowPlaying": "正在播放",
    "player.upNext": "待播清单",
    "player.lyrics": "歌词",
    "player.noLyrics": "暂无歌词",
    "player.sleepTimer": "睡眠定时器",
    "player.timerOff": "关闭",
    "player.timerTrack": "当前歌曲播完后",
    "player.min15": "15 分钟",
    "player.min30": "30 分钟",
    "player.min45": "45 分钟",
    "player.hour1": "1 小时",
    "player.devices": "播放设备",
    "player.thisDevice": "本机",
    "player.transferTo": "接力到 {device}",
    "player.repeatOff": "循环：关",
    "player.repeatAll": "循环：全部",
    "player.repeatOne": "循环：单曲",

    // Settings / Account
    "settings.title": "设置",
    "settings.preferences": "偏好设置",
    "settings.language": "界面语言",
    "settings.languageDesc": "选择应用界面的显示语言（支持即时切换）。",
    "settings.langEn": "English",
    "settings.langZh": "简体中文",
    "settings.account": "账户管理",
    "settings.loginAndPassword": "登录凭证与密码",
    "settings.displayName": "显示名称",
    "settings.username": "用户名",
    "settings.currentPassword": "当前密码",
    "settings.newPassword": "新密码",
    "settings.saveAccount": "保存账户信息",
    "settings.thisDevice": "当前设备",
    "settings.deviceName": "设备名称",
    "settings.save": "保存",
    "settings.playbackOutput": "播放设备",
    "settings.noOtherDevices": "暂无其他设备连接",
    "settings.signedInBrowsers": "已登录的浏览器会话",
    "settings.sessionsDesc": "每个浏览器保持独立的长期登录会话。撤销会话将退出该浏览器。",
    "settings.signOut": "退出此设备登录",
    "settings.adminUserMgmt": "管理员 · 用户管理",
    "settings.adminDesc": "发送一次性邀请链接，让其他用户自主设置密码并获取专属的独立个人音乐库与下载权限。",
    "settings.inviteLink": "邀请新用户（发送自设密码链接）",
    "settings.createDirect": "直接创建新用户（管理员设定密码）",
    "settings.pendingInvites": "等待接受的邀请链接",
    "settings.accounts": "所有账户列表",
    "settings.copyUrl": "复制链接",
    "settings.copied": "已复制！",
    "settings.revoke": "撤销",
    "settings.resetLink": "重置密码链接",
    "settings.signOutAll": "全部下线",
    "settings.remove": "删除账户",

    // Modals & General
    "common.cancel": "取消",
    "common.confirm": "确定",
    "common.delete": "删除",
    "common.save": "保存",
    "common.back": "返回",
    "common.edit": "编辑",
    "modal.deleteSongTitle": "删除歌曲",
    "modal.deleteSongMsg": "确定从资料库删除“{title}”？此操作不可逆。",
    "modal.deletePlaylistTitle": "删除歌单",
    "modal.deletePlaylistMsg": "确定删除歌单“{title}”？歌单内的歌曲仍会保留在资料库中。",
    "modal.editSongTitle": "编辑歌曲信息",
  },
};

const I18nContext = createContext<I18nContextType>({
  lang: "zh",
  setLang: () => {},
  t: (key: string) => key,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>("zh");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as Language | null;
      if (saved === "en" || saved === "zh") {
        setLangState(saved);
        document.documentElement.lang = saved;
      } else {
        // Default to zh if Chinese preferred by user or system
        const navLang = navigator.language.toLowerCase();
        const initial = navLang.startsWith("zh") ? "zh" : "zh"; // Defaulting to zh as requested
        setLangState(initial);
        document.documentElement.lang = initial;
      }
    } catch {
      // ignore
    }
  }, []);

  const setLang = (next: Language) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
      document.documentElement.lang = next;
    } catch {
      // ignore
    }
  };

  const t = useCallback((key: string, params?: Record<string, string | number>): string => {
    let str = DICTIONARY[lang]?.[key] ?? DICTIONARY.en?.[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        str = str.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
      }
    }
    return str;
  }, [lang]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useLanguage() {
  return useContext(I18nContext);
}

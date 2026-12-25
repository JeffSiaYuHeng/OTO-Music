import { artistVariants, stripVersionNoise } from './order';

// Compact Traditional -> Simplified CJK table for music titles & artist names.
const TRAD_CHARS = "萬與專業東絲兩嚴喪個臨為麗舉麼義烏樂喬習鄉書買亂爭於雲亞產親億僅從儀們價眾優會傘偉傳傷倫偽體餘側偵傑備傢傾儲兒黨關興內冊寫軍農淨準涼減幾鳳憑凱擊劃劉則剛創別劑劍劇辦務動勵勁勞勢勳勝區醫華協單賣衛卻廠壓厭厲縣參雙發變葉號嘆後嗎聽啟吳員響喚問啞喲嗚團園圍國圖圓場壞堅執墮報塊塗壯聲處夠夢頭奮奧奪獎妝媽學孫寧寶實宮寬寵審尋對導爾塵尷盡屆屬層歲島峽嵐嶺嶽幣帥師幫帶帳廣慶廢廳開異棄張強彈歸當錄彷徑復徵徹憶憂總戀恆惡愛態慣慮應懷懶懸戰戲戶擔拋擁擇捨掃掛採換揮損搖搶撐敗敵數斷無舊時晝暫暢曆曉術機殺雜權條來楊極構標樹樣橋檢樓橫櫻歡歐歷殘毀氣漢湯決沒淺淚漸灣滿漲潔潛濕濟濤濱灑灘滅燈靈災點煙煩熱燒營煉爛牽犧狀獨獵獸獻環現瓊電畫療瘋盜盤監著睜瞭確禮離種稱穩窮競筆簡節築類緊細終組結絕給統經綠維網緒線緣編緩練織繞繪繼續罰罷羅聖聞聯聰職脈脫腦腳臉臺藝蒼蘇榮藥蓋藍虛虧蟲雖蝦衝補裝裡製複見規視覺觀觸訂計訊討讓訓記講許論設訪證評識詞試詩話該詳語誤說誰課調談請諾讀讚豐貝負財責貨質貧購費貼貴貸貿賞賭賴賺賽贈贊贏趕車軌軒軟較載輕輪輸轉辭還這進遠違連遲週遊運過達適選遺邊郵鄰針釣銀鋼錢錦錯鍵鍾鎖鎮鏡鐘鐵長門閃閉閒間閣閱陽陰陣階陳陸險隨隱難霧靜頁頂項順須領題顏願顧顯風飄飛飯飲飾飽餅養馬馳驅駐駕駛驗驚髮鬧魚魯鮮鳥鳴鴨鴻鵝麥黃齊齒龍龜";
const SIMP_CHARS = "万与专业东丝两严丧个临为丽举么义乌乐乔习乡书买乱争于云亚产亲亿仅从仪们价众优会伞伟传伤伦伪体余侧侦杰备家倾储儿党关兴内册写军农净准凉减几凤凭凯击划刘则刚创别剂剑剧办务动励劲劳势勋胜区医华协单卖卫却厂压厌厉县参双发变叶号叹后吗听启吴员响唤问哑哟呜团园围国图圆场坏坚执堕报块涂壮声处够梦头奋奥夺奖妆妈学孙宁宝实宫宽宠审寻对导尔尘尴尽届属层岁岛峡岚岭岳币帅师帮带帐广庆废厅开异弃张强弹归当录仿径复征彻忆忧总恋恒恶爱态惯虑应怀懒悬战戏户担抛拥择舍扫挂采换挥损摇抢撑败敌数断无旧时昼暂畅历晓术机杀杂权条来杨极构标树样桥检楼横樱欢欧历残毁气汉汤决没浅泪渐湾满涨洁潜湿济涛滨洒滩灭灯灵灾点烟烦热烧营炼烂牵牺状独猎兽献环现琼电画疗疯盗盘监着睁了确礼离种称稳穷竞笔简节筑类紧细终组结绝给统经绿维网绪线缘编缓练织绕绘继续罚罢罗圣闻联聪职脉脱脑脚脸台艺苍苏荣药盖蓝虚亏虫虽虾冲补装里制复见规视觉观触订计讯讨让训记讲许论设访证评识词试诗话该详语误说谁课调谈请诺读赞丰贝负财责货质贫购费贴贵贷贸赏赌赖赚赛赠赞赢赶车轨轩软较载轻轮输转辞还这进远违连迟周游运过达适选遗边邮邻针钓银钢钱锦错键钟锁镇镜钟铁长门闪闭闲间阁阅阳阴阵阶陈陆险随隐难雾静页顶项顺须领题颜愿顾显风飘飞饭饮饰饱饼养马驰驱驻驾驶验惊发闹鱼鲁鲜鸟鸣鸭鸿鹅麦黄齐齿龙龟";
const TRAD_TO_SIMP = new Map<string, string>(
  Array.from(TRAD_CHARS, (ch, i) => [ch, SIMP_CHARS[i]]),
);

export function toSimplifiedCjk(s: string): string {
  let out = '';
  for (const ch of s) {
    out += TRAD_TO_SIMP.get(ch) ?? ch;
  }
  return out;
}

export function normLyricText(s: string): string {
  return toSimplifiedCjk(s)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, '');
}

export function cleanTitleForSearch(raw: string): string {
  let out = stripVersionNoise(raw);
  out = out.replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '').trim();
  out = out.replace(/[（(【\[][^）)】\]]*[）)】\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return out || raw.trim();
}

export function buildArtistCandidates(rawArtist: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (v: string) => {
    const t = v.trim();
    if (!t || t.toLowerCase() === 'unknown artist') return;
    const k = t.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };

  push(rawArtist);
  const simp = toSimplifiedCjk(rawArtist);
  if (simp !== rawArtist) push(simp);

  for (const part of rawArtist.split(/\s*(?:&|,|\/|、|×|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b)\s*/i)) {
    push(part);
    const pSimp = toSimplifiedCjk(part);
    if (pSimp !== part) push(pSimp);
  }
  for (const v of artistVariants(rawArtist)) {
    push(v);
  }
  const cjkOnly = rawArtist.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g)?.join(' ');
  if (cjkOnly) {
    push(cjkOnly);
    const cSimp = toSimplifiedCjk(cjkOnly);
    if (cSimp !== cjkOnly) push(cSimp);
  }
  const latinOnly = rawArtist.match(/[A-Za-z][A-Za-z0-9' .-]{1,}/g)?.join(' ').trim();
  if (latinOnly && latinOnly.length >= 2) push(latinOnly);

  return out.slice(0, 8);
}

export function isDistinctiveTitle(title: string): boolean {
  const n = normLyricText(title);
  const hasCjk = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(n);
  return hasCjk ? n.length >= 2 : n.length >= 4;
}

export function matchTitleScore(candidateTitle: string, targetTitle: string): number {
  const a = normLyricText(cleanTitleForSearch(candidateTitle));
  const b = normLyricText(cleanTitleForSearch(targetTitle));
  if (!a || !b) return 0;
  if (a === b) return 45;

  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);
  const hasCjk = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(a + b);
  const minThreshold = hasCjk ? 2 : 4;

  if (minLen >= minThreshold && minLen / maxLen >= 0.5 && (a.includes(b) || b.includes(a))) {
    return 25;
  }
  return 0;
}

export function artistMatchesAny(candidateArtist: string, artistCandidates: string[]): boolean {
  const cand = normLyricText(candidateArtist);
  if (!cand) return false;
  for (const a of artistCandidates) {
    const na = normLyricText(a);
    if (na.length >= 2 && (cand.includes(na) || na.includes(cand))) return true;
  }
  return false;
}

export interface CandidateScoreInput {
  candidateTitle?: string;
  candidateArtist?: string;
  candidateDurationSec?: number;
  hasSynced?: boolean;
  targetCleanTitle: string;
  artistCandidates: string[];
  targetDurationSec: number;
  /** True when the search query did not include the artist name. */
  strictTitleOnly?: boolean;
}

/**
 * Score a lyrics candidate; returns `-1` when it should be rejected outright
 * so unrelated songs are never cached or shown as false positives.
 */
export function scoreLyricCandidate(input: CandidateScoreInput): number {
  const tScore = input.candidateTitle
    ? matchTitleScore(input.candidateTitle, input.targetCleanTitle)
    : 0;
  if (tScore === 0) return -1;

  const aMatch = input.candidateArtist
    ? artistMatchesAny(input.candidateArtist, input.artistCandidates)
    : false;
  const durDiff =
    input.targetDurationSec > 0 &&
    input.candidateDurationSec &&
    input.candidateDurationSec > 0
      ? Math.abs(input.candidateDurationSec - input.targetDurationSec)
      : null;

  // Reject if artist does not match AND duration is either missing or >12s off
  if (!aMatch && (durDiff === null || durDiff > 12)) {
    return -1;
  }
  // In title-only searches, require artist match or very tight duration (<=8s)
  if (input.strictTitleOnly && !aMatch && (durDiff === null || durDiff > 8)) {
    return -1;
  }
  // Even if artist matches, reject obvious wrong cuts (>35s duration mismatch)
  if (durDiff !== null && durDiff > 35) {
    return -1;
  }

  let score = tScore;
  if (input.hasSynced) score += 25;
  if (aMatch) score += 40;
  if (durDiff !== null) {
    if (durDiff <= 3) score += 30;
    else if (durDiff <= 8) score += 18;
    else if (durDiff <= 18) score += 6;
    else score -= 15;
  }

  return score >= 65 ? score : -1;
}

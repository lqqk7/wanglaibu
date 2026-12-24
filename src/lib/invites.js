// 只识别能逐句解释的短邀约。遇到疑问、引述或未识别的正文，整条保留。
(() => {
  const mutual = /^(?:来|欢迎|求|一起)?(?:互关|互粉|互赞|互访|互fo|互相关注|互相点赞)|^(?:有关必回|有赞必回|关必回|粉必回|赞必回)|^(?:f4f|l4l|followforfollow|likeforlike)(?=$|#)/i;
  const social = /^(?:在线的(?:朋友们?)?来?(?:集合|报到|签到)|评论区(?:扣个?|打个?|留个?)1|(?:欢迎|来|一起)(?:交个?朋友|认识新朋友|扩列|报到|签到))/;
  const extra = /^(?:#(?:互关|互粉|互赞|互访|互fo|互相关注|互相点赞|扩列|交友|f4f|l4l)|留言必回|评论必回|回关|回赞|在线的|交个?朋友|认识新朋友|扩列|报到|签到|扣个?1|打个?1)/i;

  globalThis.wlbInviteReason = function (text) {
    if (typeof text !== 'string' || text.length > 160) return '';
    const plain = text.normalize('NFKC').replace(/關/g, '关').replace(/讚/g, '赞')
      .replace(/評論區/g, '评论区').replace(/報到/g, '报到').replace(/在線/g, '在线');
    if (/[.。]{2}/.test(plain)) return '';
    const parts = plain.split(/[,。;、!~.❤💕🤝👏👍🙌👋\uFE0F]+/u).map(x => x.trim()).filter(Boolean);
    if (!parts.length || parts.join('').length > 48) return '';
    let reason = '';
    for (let part of parts) {
      if (/^(?:f4f|l4l|follow for follow|like for like)$/i.test(part)) {
        reason = 'mutual';
        continue;
      }
      part = part.replace(/\s+/g, '');
      while (part) {
        const match = part.match(mutual) || part.match(social) || part.match(extra);
        if (!match) return '';
        if (mutual.test(part)) reason = 'mutual';
        else if (!reason && social.test(part)) reason = 'social';
        part = part.slice(match[0].length);
      }
    }
    return reason;
  };
})();

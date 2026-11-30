const characterTiers = ["N","R","SR","SSR","UR"];
const characterRoles = {
  "攻击型":["虚晃连击","终结一击","造成 6 点伤害"],
  "防御型":["坚壁守阵","壁垒反击","格挡 5 点并造成 2 点伤害"],
  "均衡型":["扰能脉冲","攻守合一","造成 4 点伤害并格挡 2 点"],
  "辅助型":["应急治疗","生命礼赞","恢复 5 点生命并回复 1 能量"]
};
function characterAbilities(card) {
  const [second,ultimate,effect]=characterRoles[card.role];
  return [card.signature,second,"逆境蓄能 · 半血存活时回复 1 能量，每队一次",
    ultimate+" · "+effect+"，每队一次","觉醒 · 能量不足时免费释放一次专属技能"].slice(0,characterTiers.indexOf(card.tier)+1);
}

const reading=['#ai .flow','#sectors .flow','#val-pe .flow','#val-pb .flow','#val-ps .flow','#valuation-diagrams .quarter-sum'];
export const FLOW_LOCATIONS={
 '奎叔完整備課-2026-09-15.html':[...reading,'#lecturer-self-check .flow'],
 '分享教材/after-class.html':reading,
 '分享教材/classroom.html':['[data-slide]:has(.profit-context) .flow','[data-slide]:has(#pe-four-quarter-title) .quarter-sum'],
};
export function coverageErrors(counts,total,selectors){
 const errors=[];
 for(const selector of selectors){
  const rows=counts.filter(x=>x.selector===selector);
  if(rows.length!==1||rows[0].count!==1)errors.push(`${selector} 應有1張，實際${rows.length===1?rows[0].count:'缺少或重複量測'}張`);
 }
 if(total!==selectors.length)errors.push(`實際${total}張，教學位置清單為${selectors.length}張`);
 return errors;
}

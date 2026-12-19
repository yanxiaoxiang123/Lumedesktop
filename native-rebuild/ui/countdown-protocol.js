// Pure countdown date conversion shared by commands and rendering.
// Days since 1970-01-01 <-> the value of a date input, in UTC so no zone shifts it.
export const countdownDateValue=days=>Number.isInteger(days)&&days>0?new Date(days*86400000).toISOString().slice(0,10):'';
export function countdownDays(value){
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value||'');if(!match)return null;
  const time=Date.UTC(Number(match[1]),Number(match[2])-1,Number(match[3]));
  const days=Math.round(time/86400000);
  return Number.isInteger(days)&&days>0&&days<=2932896&&new Date(time).getUTCDate()===Number(match[3])?days:null;
}

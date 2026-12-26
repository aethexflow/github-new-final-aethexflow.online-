// Stable public contract. New versions add fields/routes, never silently change v1.
export const API_VERSION = 1;
export const PRESENTATION_DEFAULTS = {
  greeting: 'Peace be upon you',
  tagline: 'Your AI workspace. Your device. Your data.',
  accent: '#dc1740',
  darkAccent: '#ff4569',
  labels: {chat:'AI Chat',automation:'Automation', 'video-plan':'Video Planner','video-dub':'Local Voice Studio','aethi-hub':'Aethi Hub'},
  downloadLabel: 'Download Aethi',
};
export function presentation(value:any) {
  const obj=value && typeof value==='object' && !Array.isArray(value)?value:{};
  const text=(v:any,f:string,n:number)=>typeof v==='string'&&v.trim()&&v.length<=n?v.trim():f;
  const hex=(v:any,f:string)=>typeof v==='string'&&/^#[0-9a-fA-F]{6}$/.test(v)?v:f;
  const labels:any={};
  for(const [key,fallback] of Object.entries(PRESENTATION_DEFAULTS.labels))labels[key]=text(obj.labels?.[key],fallback,40);
  return {greeting:text(obj.greeting,PRESENTATION_DEFAULTS.greeting,90),tagline:text(obj.tagline,PRESENTATION_DEFAULTS.tagline,160),accent:hex(obj.accent,PRESENTATION_DEFAULTS.accent),darkAccent:hex(obj.darkAccent,PRESENTATION_DEFAULTS.darkAccent),labels,downloadLabel:text(obj.downloadLabel,PRESENTATION_DEFAULTS.downloadLabel,40)};
}

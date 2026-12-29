/** Owner-facing playback report. Deliberately excludes signed addresses, tokens, keys,
 * cookies, query strings, response bodies, and free-form browser error messages. */
export type StreamDiagnostic={recordId?:string;providerOrigin?:string;linkField?:string;format?:string;providerStatus?:number|string};
export const declaredFormat=(value:unknown)=>{
 const v=typeof value==="string"?value.toLowerCase():"";
 if(/mpegurl|\bm3u8\b|\bhls\b/.test(v))return "HLS";
 if(/matroska|\bmkv\b/.test(v))return "MKV / Matroska";
 if(/\bmp4\b|\bm4v\b/.test(v))return "MP4";
 if(/\bwebm\b/.test(v))return "WebM";
 if(/\bmov\b|quicktime/.test(v))return "QuickTime";
 if(/\bmpegts\b|mp2t/.test(v))return "MPEG-TS";
 return "Not declared";
};
export function mediaErrorHint(message:unknown){
 const m=typeof message==="string"?message:"";
 for(const code of ["DEMUXER_ERROR_COULD_NOT_OPEN","DEMUXER_ERROR_NO_SUPPORTED_STREAMS","PIPELINE_ERROR_DECODE","PIPELINE_ERROR_NETWORK","DECODER_ERROR_NOT_SUPPORTED","MEDIA_ERR_SRC_NOT_SUPPORTED","MEDIA_ERR_DECODE"])if(m.includes(code))return code;
 return "Not reported";
}
export function safeOrigin(value:unknown){
 try{const u=new URL(String(value||""));return /^https?:$/.test(u.protocol)?u.origin:"Not reported"}catch{return "Not reported"}
}
export function sourceDetails(value:unknown,hls:boolean){
 try{
  const u=new URL(String(value||""));
  if(u.protocol!=="https:")return {delivery:"Local or other source",host:"Not reported",extension:"Unknown",player:hls?"HLS":"Native video"};
  const proxy=u.hostname==="api.reelplexi.com"&&/^\/v1\/stream\/proxy(?:\/|$)/i.test(u.pathname);
  const isProvider=/(^|\.)reelplexi\.com$/i.test(u.hostname);
  const ext=/\.(mp4|m4v|mkv|webm|m3u8|mov|ts)(?:$)/i.exec(u.pathname)?.[1]?.toLowerCase()||"Unknown";
  return {delivery:proxy?"Reelplexi signed proxy":isProvider?"Reelplexi-hosted source":"Other CDN / media host",host:u.hostname.slice(0,160),extension:ext,player:hls||ext==="m3u8"?"HLS":"Native video"};
 }catch{return {delivery:"No stream returned",host:"Not reported",extension:"Unknown",player:"None"}}
}
export function buildPlaybackReport(input:{app:string;mode:string;url?:string;hls?:boolean;recordId?:string;diagnostic?:StreamDiagnostic;result:string;mediaCode?:number;mediaHint?:string;pageOrigin?:string;apiStatus?:number|null}){
 const d=input.diagnostic||{},s=sourceDetails(input.url,!!input.hls);
 const id=d.recordId||input.recordId||"";
 const field=["stream_url","streamUrl","url","original file field from stream response","Unknown"].includes(d.linkField||"")?d.linkField:"Unknown";
 const format=["HLS","MKV / Matroska","MP4","WebM","QuickTime","MPEG-TS","Not declared"].includes(d.format||"")?d.format:"Not declared";
 const providerStatus=typeof d.providerStatus==="number"&&Number.isInteger(d.providerStatus)?String(d.providerStatus):d.providerStatus==="accepted"?"Accepted":"Not reported";
 return [
  input.app+" — playback diagnostic",
  "Record: "+(/^[\w/-]{1,120}$/.test(id)?id:"Not reported"),
  "Page: "+safeOrigin(input.pageOrigin),
  "API origin: "+safeOrigin(d.providerOrigin),
  "Mode: "+input.mode,
  "Delivery: "+s.delivery,
  "Media host: "+s.host,
  "Stream field: "+field,
  "Format: "+format+"; extension: "+s.extension,
  "Player engine: "+s.player,
  "Provider response: "+providerStatus,
  "Studio HTTP: "+(input.apiStatus||"Not reported"),
  "Result: "+input.result,
  "Media error: "+(input.mediaCode||"None")+(input.mediaCode?" ("+mediaErrorHint(input.mediaHint)+")":""),
 ].join("\n");
}

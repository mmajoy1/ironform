import {chapterCounts,verseCodes} from './scripture.js';
export const BKEY='ironform:bibleKey',BIBLE='ironform:bible',DAILY_CACHE='ironform:nkjvDaily:v3';
const chapters=chapterCounts.flatMap(([book,count])=>Array.from({length:count},(_,i)=>({book,ch:i+1})));
const mod=(n,d)=>(n%d+d)%d;
const dayNumber=date=>Math.floor(Date.parse(date+'T12:00:00Z')/86400000);
const rotationStart='2026-12-11';
// References only. The user's existing NKJV connection supplies the verse text.
const curatedVerses=[
 ['1 Corinthians',16,13],
 ['Joshua',14,12],
 ['Acts',5,29],
 ['1 Samuel',17,45],
 ['Nehemiah',6,3],
 ['Daniel',6,10],
 ['2 Timothy',4,7],
 ['Exodus',14,14],
 ['Mark',4,39],
 ['Judges',6,12],
 ['Romans',8,31],
 ['Deuteronomy',31,6],
 ['Acts',4,20],
 ['2 Chronicles',20,17],
 ['Philippians',3,14],
 ['Isaiah',40,31],
 ['2 Samuel',22,30],
 ['Luke',9,62],
 ['Esther',4,16],
 ['James',1,12],
 ['Proverbs',28,1],
 ['Hebrews',10,39],
 ['Micah',7,8],
 ['2 Corinthians',12,9],
 ['1 Kings',18,21],
 ['John',16,33],
 ['Psalm',27,1],
 ['Ephesians',6,13],
 ['Jeremiah',1,19],
 ['1 Peter',5,8]
];
export function curatedVerse(date){
 if(date<rotationStart)return null;
 const [book,chapter,verse]=curatedVerses[mod(dayNumber(date)-dayNumber(rotationStart),curatedVerses.length)];
 return {id:`${verseCodes[book]}.${chapter}.${verse}`,reference:`${book} ${chapter}:${verse}`};
}
export function dailyChapter(date){
 const n=dayNumber(date);
 // 173 and 1,189 are coprime: visit every chapter before repeating a chapter.
 return {...chapters[mod(n*173,chapters.length)],seed:n};
}
export function bibleKey(){try{return localStorage.getItem(BKEY)||'';}catch{return '';}}
export function dailyCache(){try{const c=JSON.parse(localStorage.getItem(DAILY_CACHE)||'{}');return c&&typeof c==='object'&&!Array.isArray(c)?c:{};}catch{return {};}}
export function cachedVerse(date){
 const item=dailyCache()[date],chosen=curatedVerse(date);
 return item?.text&&(!chosen||chosen.id===item.verseId)?item:null;
}
async function request(path,key){const response=await fetch('https://rest.api.bible/v1'+path,{headers:{'api-key':key}});if(!response.ok)throw Error(`Scripture could not load (${response.status}). Check your connection and NKJV access.`);return response.json();}
export async function findBible(key){
 let cached;try{cached=JSON.parse(localStorage.getItem(BIBLE)||'null');}catch{}
 if(cached?.id)return cached;
 const response=await request('/bibles?language=eng&include-full-details=true',key);
 const bible=(response.data||[]).find(b=>(b.name||'').toLowerCase().includes('new king james')||((b.abbreviation||'')+' '+(b.abbreviationLocal||'')).toLowerCase().includes('nkjv'));
 if(!bible)throw Error('NKJV is not enabled for this API.Bible key.');
 const saved={id:bible.id,name:bible.name};localStorage.setItem(BIBLE,JSON.stringify(saved));return saved;
}
const pending=new Map();
async function selectLegacyVerse(biblePath,date,key){
 const chapter=dailyChapter(date),id=`${verseCodes[chapter.book]}.${chapter.ch}`;
 const list=await request(`${biblePath}/chapters/${id}/verses`,key);
 const verses=(list.data||[]).filter(v=>v.id&&v.id.startsWith(id+'.'));
 if(!verses.length)throw Error('No verses were returned for this reading.');
 return verses[mod(chapter.seed*37+17,verses.length)];
}
export async function getDailyVerse(date,force=false){
 const old=cachedVerse(date);if(!force&&old)return old;
 const key=bibleKey();if(!key)return old||null;
 if(pending.has(date)&&!force)return pending.get(date);
 const work=(async()=>{
   const bible=await findBible(key);
   const biblePath=`/bibles/${encodeURIComponent(bible.id)}`;
   const chosen=curatedVerse(date)||await selectLegacyVerse(biblePath,date,key);
   const response=await request(`${biblePath}/verses/${encodeURIComponent(chosen.id)}?content-type=text&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=false`,key);
   const text=String(response.data?.content||'').trim();if(!text)throw Error('No verse text was returned.');
   if(response.data?.id&&response.data.id!==chosen.id)throw Error('The verse returned did not match today’s reading.');
   const item={verseId:chosen.id,ref:response.data?.reference||chosen.reference||chosen.id,text,at:Date.now()};
   const cache={...dailyCache(),[date]:item},dates=Object.keys(cache).sort().slice(-90);
   // A quota failure should not hide a successfully fetched verse.
   try{localStorage.setItem(DAILY_CACHE,JSON.stringify(Object.fromEntries(dates.map(d=>[d,cache[d]]))));}catch{}
   return item;
 })();pending.set(date,work);
 try{return await work;}finally{pending.delete(date);}
}

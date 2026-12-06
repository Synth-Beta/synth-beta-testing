import {buildRewind,Input,Show} from './rewind';
import {communityRewind,quizResult} from './community';
function assert(x:unknown,msg:string){if(!x)throw new Error(msg);}
const base:Input={userId:'test',year:2026,cutoff:'2026-12-03',shows:[]};
const show:Show={id:'a',date:'2026-07-01',artists:[{id:'a',name:'Artist A'}],genres:['Rock'],venue:{id:'v',name:'Venue A'},city:'DC'};
assert(buildRewind(base)===null,'zero routes to community');
for(const shows of [[show],[show,show],[show,{...show,id:'b'},{...show,id:'c',date:'2026-08-01'}],[{...show,artists:[],genres:[],venue:undefined,city:undefined}]]){const deck=buildRewind({...base,shows})!;assert(deck.length===10,'ten slides');assert(new Set(deck.map(s=>s.id)).size===10,'unique IDs');assert(deck[0].id==='intro'&&deck[9].id==='summary','bookends');assert(JSON.stringify(deck)===JSON.stringify(buildRewind({...base,shows})),'deterministic');}
assert(buildRewind({...base,shows:[show,show]})![1].headline==='1 show','dedup');
assert(buildRewind({...base,shows:[{...show,date:'2026-12-04'}]})===null,'future excluded');
assert(communityRewind(2026,[],[]).length===10,'community ten');assert(quizResult([0,0,0,0])==='The Road Warrior','quiz');assert(quizResult([0])===null,'incomplete quiz');

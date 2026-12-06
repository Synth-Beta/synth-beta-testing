import type {Slide,Named} from './rewind.ts';
export const quiz = [
 {question:'Your dream concert night?',answers:['A road trip to a new city','Seeing my favorite artist again','Finding a band I have never heard','Going with my favorite people']},
 {question:'What gets you to buy a ticket?',answers:['A destination worth exploring','An artist I already love','A lineup full of surprises','Friends who are going']},
 {question:'What do you remember most?',answers:['The place and the adventure','The songs I waited to hear','The unexpected opener','The people I shared it with']},
 {question:'What is next on your live music list?',answers:['A legendary venue far away','Another night with my favorite band','A genre I have never seen live','A show with my concert crew']}
];
const types=['The Road Warrior','The Loyalist','The Discovery Junkie','The Connector'];
export function quizResult(answers:number[]){if(answers.length!==quiz.length||answers.some(a=>!Number.isInteger(a)||a<0||a>3))return null;const counts=[0,0,0,0];answers.forEach(a=>counts[a]++);const tied=counts.map((n,i)=>({n,i})).filter(x=>x.n===Math.max(...counts)).map(x=>x.i);return types[[...answers].reverse().find(a=>tied.includes(a))!];}
export function communityRewind(year:number, artists:Named[], genres:string[], answers:number[]=[]):Slide[]{const result=quizResult(answers);const genreItems=genres.slice(0,5).map(name=>({id:name.toLowerCase(),name}));return [
{id:'intro',title:'Synth Rewind',headline:`${year} in live music`,body:'Every great concert story starts somewhere.'},
{id:'community-artists',title:'On the Synth stage',headline:artists.length?'Artists our community saw':'Find your next favorite',body:artists.length?'A selection of artists from the community’s logged shows.':'Explore artists and find your next show.',items:artists.slice(0,5)},
{id:'community-genres',title:'Across the musical spectrum',headline:genres.length?'Sounds from our community':'What sounds like you?',body:genres.length?'A look at genres showing up in community concert logs.':'From intimate acoustic sets to arena-sized singalongs.',items:genreItems},
{id:'dream',title:'Your next encore',headline:'Build your dream lineup',body:'Think of the artists you would drop everything to see.'},
...quiz.map((q,i)=>({id:`quiz-${i}`,title:`Concert personality · ${i+1} of ${quiz.length}`,headline:q.question,body:'Choose the answer that feels most like you.',items:q.answers.map((name,j)=>({id:String(j),name}))})),
{id:'personality',title:'Your concert personality',headline:result??'Your personality awaits',body:result?'Based on your quiz answers, not your concert history.':'Finish the quiz to reveal your result.'},
{id:'summary',title:`My ${year} Synth Rewind`,headline:result??'My next live music chapter',body:'A new year of live music awaits.'}
];}
